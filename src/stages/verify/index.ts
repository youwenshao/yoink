import type { DistilledSite } from '../../types/distill.js';
import type { ComputedNode, NormalizedCapture } from '../../types/ir.js';
import type { CalibrationPatchMap } from '../../types/lift.js';
import type {
  BreakpointVerification,
  IterationRecord,
  VerificationOptions,
  VerificationReport,
} from '../../types/verify.js';
import { launchCaptureBrowser } from '../capture/browser.js';
import { generateCalibrationPatches } from '../lift/calibrator.js';
import { refineWithFeedback } from '../lift/index.js';
import { diffBoundingBoxes } from './box-diff.js';
import { renderHermetically } from './hermetic-runner.js';
import { computePngSsim } from './ssim.js';

export { computePngSsim } from './ssim.js';
export { computeRectIoU, diffBoundingBoxes } from './box-diff.js';
export { renderHermetically } from './hermetic-runner.js';

/**
 * Closed differential verification loop:
 * 1. Renders the regenerated internal snapshot hermetically across all breakpoints.
 * 2. Computes windowed SSIM + visual diff heatmap + [data-yoink-id] bounding-box IoU & divergences.
 * 3. If below thresholds, translates divergences into CalibrationPatchMap overrides,
 *    regenerates the snapshot cleanly, and re-verifies until converged or maxIterations.
 */
export async function verifyReconstruction(
  initialSnapshotHtml: string,
  primaryCapture: NormalizedCapture,
  distilled: DistilledSite,
  options: VerificationOptions = {},
): Promise<VerificationReport> {
  const minSsim = options.minSsim ?? 0.88;
  const minMedianIoU = options.minMedianIoU ?? 0.85;
  const maxIterations = Math.max(1, options.maxIterations ?? 4);

  const selectedBpNames = options.breakpoints ?? Object.keys(primaryCapture.breakpoints);
  const bpsToVerify = selectedBpNames
    .map((name) => primaryCapture.breakpoints[name]?.breakpoint)
    .filter((b): b is NonNullable<typeof b> => Boolean(b));

  const breakpointRoots: Record<string, ComputedNode> = {};
  for (const bp of bpsToVerify) {
    breakpointRoots[bp.name] = primaryCapture.breakpoints[bp.name].root;
  }

  const browser = await launchCaptureBrowser({ executablePath: options.executablePath });

  let currentHtml = initialSnapshotHtml;
  let currentPatches: CalibrationPatchMap = {};
  let bestScore = -1;
  let bestHtml = initialSnapshotHtml;
  let bestPatches: CalibrationPatchMap = {};
  let bestVerifications: Record<string, BreakpointVerification> = {};
  const history: IterationRecord[] = [];
  const allBlocked = new Set<string>();
  let converged = false;

  try {
    for (let iter = 1; iter <= maxIterations; iter++) {
      const rendered = await renderHermetically(browser, currentHtml, bpsToVerify);
      const bpVerifications: Record<string, BreakpointVerification> = {};

      let iterMinSsim = 1;
      let iterSumSsim = 0;
      let iterMinMedianIoU = 1;
      let iterHermetic = true;

      for (const bp of bpsToVerify) {
        const origBp = primaryCapture.breakpoints[bp.name];
        const recon = rendered[bp.name];
        for (const req of recon.blockedExternalRequests) {
          allBlocked.add(req);
        }
        if (!recon.hermetic) iterHermetic = false;

        const ssimRes = computePngSsim(origBp.fullPageScreenshotBase64, recon.screenshotBase64);
        const boxRes = diffBoundingBoxes(origBp.root, recon.boxes, 0.88);

        // If page heights diverge significantly, append height-mismatch notice
        if (Math.abs(origBp.scrollHeight - recon.scrollHeight) > 24) {
          boxRes.divergences.unshift({
            nodeId: origBp.root.id,
            tag: origBp.root.tag,
            kind: 'height-mismatch',
            originalRect: origBp.root.rect,
            reconstructedRect: {
              x: 0,
              y: 0,
              width: bp.width,
              height: recon.scrollHeight,
            },
            iou: ssimRes.heightRatio,
            dx: 0,
            dy: 0,
            dw: 0,
            dh: recon.scrollHeight - origBp.scrollHeight,
          });
        }

        const bv: BreakpointVerification = {
          breakpoint: bp.name,
          width: bp.width,
          height: bp.height,
          originalPageHeight: origBp.scrollHeight,
          reconstructedPageHeight: recon.scrollHeight,
          ssim: ssimRes.ssim,
          luminanceSsim: ssimRes.luminanceSsim,
          heightRatio: ssimRes.heightRatio,
          medianIoU: boxRes.medianIoU,
          meanIoU: boxRes.meanIoU,
          matchedBoxes: boxRes.matchedBoxes,
          totalBoxes: boxRes.totalBoxes,
          divergences: boxRes.divergences,
          hermetic: recon.hermetic,
          blockedExternalRequests: recon.blockedExternalRequests,
          originalPngBase64: origBp.fullPageScreenshotBase64,
          reconstructedPngBase64: recon.screenshotBase64,
          diffHeatmapPngBase64: ssimRes.diffHeatmapBase64,
        };

        bpVerifications[bp.name] = bv;
        iterMinSsim = Math.min(iterMinSsim, bv.ssim);
        iterSumSsim += bv.ssim;
        iterMinMedianIoU = Math.min(iterMinMedianIoU, bv.medianIoU);
      }

      const iterMeanSsim =
        bpsToVerify.length > 0 ? Math.round((iterSumSsim / bpsToVerify.length) * 10000) / 10000 : 1;

      const patchCount = Object.values(currentPatches).reduce(
        (sum, bpMap) => sum + Object.keys(bpMap).length,
        0,
      );

      const strippedBps: IterationRecord['breakpoints'] = {};
      for (const [k, v] of Object.entries(bpVerifications)) {
        const {
          originalPngBase64: _o,
          reconstructedPngBase64: _r,
          diffHeatmapPngBase64: _d,
          ...rest
        } = v;
        strippedBps[k] = rest;
      }

      history.push({
        iteration: iter,
        breakpoints: strippedBps,
        minSsim: iterMinSsim,
        meanSsim: iterMeanSsim,
        minMedianIoU: iterMinMedianIoU,
        patchesAppliedCount: patchCount,
      });

      const compositeScore = iterMinSsim * 0.65 + iterMinMedianIoU * 0.35;
      if (compositeScore > bestScore) {
        bestScore = compositeScore;
        bestHtml = currentHtml;
        bestPatches = currentPatches;
        bestVerifications = bpVerifications;
      }

      if (iterHermetic && iterMinSsim >= minSsim && iterMinMedianIoU >= minMedianIoU) {
        converged = true;
        break;
      }

      if (iter < maxIterations) {
        currentPatches = generateCalibrationPatches(
          iter,
          bpVerifications,
          breakpointRoots,
          currentPatches,
        );
        const regenerated = refineWithFeedback(primaryCapture, distilled, currentPatches);
        currentHtml = regenerated.html;
      }
    }
  } finally {
    await browser.close();
  }

  const hermetic = allBlocked.size === 0;
  let reason = '';
  if (converged) {
    reason = `Converged in ${history.length} iteration(s) (SSIM >= ${minSsim}, median IoU >= ${minMedianIoU}, hermetic=${hermetic}).`;
  } else if (!hermetic) {
    reason = `Failed hermeticity check: ${allBlocked.size} external request(s) attempted.`;
  } else {
    const last = history[history.length - 1];
    reason = `Reached maxIterations (${maxIterations}) with minSsim=${last?.minSsim ?? 0} (target ${minSsim}), minMedianIoU=${last?.minMedianIoU ?? 0} (target ${minMedianIoU}).`;
  }

  return {
    converged,
    reason,
    iterationsRun: history.length,
    thresholds: {
      minSsim,
      minMedianIoU,
      maxIterations,
    },
    finalBreakpoints: bestVerifications,
    history,
    bestPatches,
    finalSnapshotHtml: bestHtml,
    hermetic,
    allBlockedRequests: Array.from(allBlocked),
  };
}
