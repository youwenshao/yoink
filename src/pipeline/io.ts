import fs from 'node:fs/promises';
import path from 'node:path';
import type { DistilledSite } from '../types/distill.js';
import type { NormalizedSiteCapture, SiteCapture } from '../types/ir.js';
import type { LiftResult } from '../types/lift.js';
import type { VerificationReport } from '../types/verify.js';

export async function writeJson(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
}

export async function readJson<T>(filePath: string): Promise<T> {
  const raw = await fs.readFile(filePath, 'utf8');
  return JSON.parse(raw) as T;
}

export async function writeLiftDeliverables(
  outDir: string,
  liftResult: LiftResult,
  distilled: DistilledSite,
): Promise<{
  tokensPath: string;
  skeletonDir: string;
  snapshotDir: string;
}> {
  const tokensPath = path.join(outDir, 'tokens.json');
  await writeJson(tokensPath, distilled.tokens);

  const skeletonDir = path.join(outDir, 'skeleton');
  for (const file of liftResult.skeletonFiles) {
    const fullPath = path.join(skeletonDir, file.path);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, file.content, 'utf8');
  }

  const snapshotDir = path.join(outDir, 'internal-snapshot');
  await fs.mkdir(snapshotDir, { recursive: true });
  await fs.writeFile(path.join(snapshotDir, 'index.html'), liftResult.snapshot.html, 'utf8');

  return { tokensPath, skeletonDir, snapshotDir };
}

export async function writeVerificationArtifacts(
  outDir: string,
  report: VerificationReport,
): Promise<string> {
  const snapshotDir = path.join(outDir, 'internal-snapshot');
  await fs.mkdir(snapshotDir, { recursive: true });

  // Overwrite internal snapshot with converged best HTML
  await fs.writeFile(path.join(snapshotDir, 'index.html'), report.finalSnapshotHtml, 'utf8');

  const compactBreakpoints: Record<string, unknown> = {};
  for (const [bpName, bv] of Object.entries(report.finalBreakpoints)) {
    await fs.writeFile(
      path.join(snapshotDir, `${bpName}-original.png`),
      Buffer.from(bv.originalPngBase64, 'base64'),
    );
    await fs.writeFile(
      path.join(snapshotDir, `${bpName}-reconstructed.png`),
      Buffer.from(bv.reconstructedPngBase64, 'base64'),
    );
    await fs.writeFile(
      path.join(snapshotDir, `${bpName}-diff.png`),
      Buffer.from(bv.diffHeatmapPngBase64, 'base64'),
    );

    const {
      originalPngBase64: _o,
      reconstructedPngBase64: _r,
      diffHeatmapPngBase64: _d,
      ...summary
    } = bv;
    compactBreakpoints[bpName] = summary;
  }

  const reportPath = path.join(snapshotDir, 'verification-report.json');
  await writeJson(reportPath, {
    converged: report.converged,
    reason: report.reason,
    iterationsRun: report.iterationsRun,
    thresholds: report.thresholds,
    hermetic: report.hermetic,
    allBlockedRequests: report.allBlockedRequests,
    history: report.history,
    finalBreakpoints: compactBreakpoints,
    bestPatches: report.bestPatches,
  });

  return reportPath;
}

export async function writePipelineIntermediates(
  outDir: string,
  siteCapture: SiteCapture,
  normalized: NormalizedSiteCapture,
  distilled: DistilledSite,
): Promise<void> {
  const irDir = path.join(outDir, '.yoink-ir');
  await writeJson(path.join(irDir, 'capture.json'), siteCapture);
  await writeJson(path.join(irDir, 'normalized.json'), normalized);
  await writeJson(path.join(irDir, 'distilled.json'), distilled);
}
