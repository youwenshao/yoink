export * from './types/ir.js';
export * from './types/tokens.js';
export * from './types/distill.js';
export * from './types/lift.js';
export * from './types/verify.js';

export { capturePage, crawlSite, DEFAULT_BREAKPOINTS } from './stages/capture/index.js';
export type { CaptureOptions, CrawlOptions } from './stages/capture/index.js';

export { normalizeCapture, normalizeSite } from './stages/normalize/index.js';
export { ContentAddressedAssetStore } from './stages/normalize/asset-store.js';

export { distillCapture, distillSite } from './stages/distill/index.js';
export { extractColorTokens, oklchDistance, wcagContrastRatio } from './stages/distill/color-tokens.js';
export { extractTypeScale } from './stages/distill/type-scale.js';
export { extractSpacingAndSurfaceVocab } from './stages/distill/spacing-tokens.js';
export { detectComponents } from './stages/distill/isomorphism.js';
export { segmentPageMultimodal } from './stages/distill/segmenter.js';

export {
  liftDesign,
  refineWithFeedback,
  auditNeutralization,
  generateNeutralPlaceholder,
  generateCalibrationPatches,
  emitInternalSnapshot,
  emitReactSkeleton,
  DeterministicLifterProvider,
  GeminiLifterProvider,
  OpenAILifterProvider,
  resolveDefaultLifterProvider,
} from './stages/lift/index.js';

export {
  verifyReconstruction,
  computePngSsim,
  computeRectIoU,
  diffBoundingBoxes,
  renderHermetically,
} from './stages/verify/index.js';

export { runYoinkPipeline } from './pipeline/orchestrator.js';
export type { YoinkPipelineOptions, YoinkPipelineOutput } from './pipeline/orchestrator.js';
