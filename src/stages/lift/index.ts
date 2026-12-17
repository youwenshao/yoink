import type { DistilledSite } from '../../types/distill.js';
import type { NormalizedCapture } from '../../types/ir.js';
import type {
  CalibrationPatchMap,
  LifterMultimodalInput,
  LiftOptions,
  LiftResult,
} from '../../types/lift.js';
import { resolveDefaultLifterProvider } from './llm-provider.js';
import { auditNeutralization, collectVisibleTextsFromTree } from './neutralizer.js';
import { emitReactSkeleton } from './react-emitter.js';
import { emitInternalSnapshot } from './snapshot-emitter.js';

export {
  auditNeutralization,
  collectVisibleTextsFromTree,
  generateNeutralPlaceholder,
} from './neutralizer.js';
export {
  DeterministicLifterProvider,
  GeminiLifterProvider,
  OpenAILifterProvider,
  resolveDefaultLifterProvider,
} from './llm-provider.js';
export { generateCalibrationPatches } from './calibrator.js';
export { emitInternalSnapshot } from './snapshot-emitter.js';
export { emitReactSkeleton } from './react-emitter.js';

export async function liftDesign(
  distilled: DistilledSite,
  primaryCapture: NormalizedCapture,
  options: LiftOptions = {},
): Promise<LiftResult> {
  const provider = options.llmProvider ?? resolveDefaultLifterProvider();
  const primaryBpKey = primaryCapture.breakpoints.desktop
    ? 'desktop'
    : Object.keys(primaryCapture.breakpoints)[0];
  const primaryBp = primaryCapture.breakpoints[primaryBpKey];

  // Multimodal grounding input: pair blueprint bands with screenshot & DOM summary
  const multimodalInput: LifterMultimodalInput = {
    distilled,
    screenshotRegions: distilled.blueprint.bands.map((b) => ({
      bandId: b.id,
      role: b.role,
      pngBase64: primaryBp.viewportScreenshotBase64,
      domSummary: `role=${b.role}, layout=${b.layoutKind}, cols=${b.columnCount}, height=${b.rect.height}`,
    })),
  };

  const semantics = await provider.suggestSemantics(multimodalInput);

  // 1. Content-neutralized React + Tailwind skeleton
  const skeletonFiles = emitReactSkeleton(distilled, semantics, primaryBp.canvases);

  // 2. Programmatic neutralization audit
  const originalTexts =
    options.originalVisibleTexts ??
    Object.values(primaryCapture.breakpoints).flatMap((bp) => collectVisibleTextsFromTree(bp.root));

  let origin = options.originalOrigin;
  if (!origin) {
    try {
      origin = new URL(primaryCapture.url).origin;
    } catch {
      origin = undefined;
    }
  }

  const neutralizationAudit = auditNeutralization(skeletonFiles, originalTexts, origin);

  skeletonFiles.push({
    path: 'neutralization-report.json',
    kind: 'json',
    content: JSON.stringify(neutralizationAudit, null, 2),
  });

  // 3. 100% regenerated clean internal verification snapshot
  const snapshot = emitInternalSnapshot(
    primaryCapture.breakpoints,
    distilled.tokens,
    primaryCapture.assets,
    options.calibrationPatches,
  );

  return {
    snapshot,
    skeletonFiles,
    neutralizationAudit,
    providerUsed: provider.name,
  };
}

export function refineWithFeedback(
  primaryCapture: NormalizedCapture,
  distilled: DistilledSite,
  patches: CalibrationPatchMap,
) {
  return emitInternalSnapshot(
    primaryCapture.breakpoints,
    distilled.tokens,
    primaryCapture.assets,
    patches,
  );
}
