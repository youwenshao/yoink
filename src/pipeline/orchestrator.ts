import path from 'node:path';
import type { Breakpoint, NormalizedSiteCapture, SiteCapture } from '../types/ir.js';
import type { DistilledSite } from '../types/distill.js';
import type { LifterLLMProvider, LiftResult } from '../types/lift.js';
import type { VerificationReport } from '../types/verify.js';
import { crawlSite, DEFAULT_BREAKPOINTS } from '../stages/capture/index.js';
import { distillSite } from '../stages/distill/index.js';
import { liftDesign } from '../stages/lift/index.js';
import { normalizeSite } from '../stages/normalize/index.js';
import { verifyReconstruction } from '../stages/verify/index.js';
import {
  writeLiftDeliverables,
  writePipelineIntermediates,
  writeVerificationArtifacts,
} from './io.js';

export interface YoinkPipelineOptions {
  outDir: string;
  maxPages?: number;
  breakpoints?: Breakpoint[];
  executablePath?: string;
  minSsim?: number;
  minMedianIoU?: number;
  maxIterations?: number;
  llmProvider?: LifterLLMProvider;
  saveIntermediates?: boolean;
}

export interface YoinkPipelineOutput {
  siteCapture: SiteCapture;
  normalized: NormalizedSiteCapture;
  distilled: DistilledSite;
  lift: LiftResult;
  verification: VerificationReport;
  paths: {
    outDir: string;
    tokensPath: string;
    skeletonDir: string;
    snapshotDir: string;
    verificationReportPath: string;
  };
}

export async function runYoinkPipeline(
  url: string,
  options: YoinkPipelineOptions,
): Promise<YoinkPipelineOutput> {
  const outDir = path.resolve(options.outDir);

  // Stage 1: Capture
  const siteCapture = await crawlSite(url, {
    maxPages: options.maxPages ?? 3,
    breakpoints: options.breakpoints ?? DEFAULT_BREAKPOINTS,
    executablePath: options.executablePath,
  });

  // Stage 2: Normalize
  const normalized = normalizeSite(siteCapture);

  // Stage 3: Distill
  const distilled = distillSite(normalized);
  const primaryNormalized = normalized.pages[0];

  // Stage 4: Lift (generates skeleton + initial 100%-regenerated internal snapshot)
  const lift = await liftDesign(distilled, primaryNormalized, {
    llmProvider: options.llmProvider,
  });

  // Stage 5: Verify (closed differential render/diff/calibrate loop)
  const verification = await verifyReconstruction(
    lift.snapshot.html,
    primaryNormalized,
    distilled,
    {
      minSsim: options.minSsim ?? 0.88,
      minMedianIoU: options.minMedianIoU ?? 0.85,
      maxIterations: options.maxIterations ?? 4,
      executablePath: options.executablePath,
    },
  );

  // Write the 3 deliverables (+ optional intermediates)
  const { tokensPath, skeletonDir, snapshotDir } = await writeLiftDeliverables(
    outDir,
    lift,
    distilled,
  );
  const verificationReportPath = await writeVerificationArtifacts(outDir, verification);

  if (options.saveIntermediates) {
    await writePipelineIntermediates(outDir, siteCapture, normalized, distilled);
  }

  return {
    siteCapture,
    normalized,
    distilled,
    lift,
    verification,
    paths: {
      outDir,
      tokensPath,
      skeletonDir,
      snapshotDir,
      verificationReportPath,
    },
  };
}
