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
export { extractTypeScale, classifyGenericStack, resolvePrimaryFontFamily } from './stages/distill/type-scale.js';
export { extractFontsManifest, classifyFontSource } from './stages/distill/fonts.js';
export { extractLibrariesManifest } from './stages/distill/libraries.js';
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
export { runLiftSection } from './pipeline/lift-section.js';
export { runDesktopSlimDistill } from './pipeline/desktop-slim.js';
export { writeSlimWunderkammerArtifacts, SLIM_WUNDERKAMMER_FILES } from './pipeline/slim.js';
export { emitLiftedSection, selectBands } from './stages/lift/section-emitter.js';
export type {
  DetectedLibrary,
  FontManifestEntry,
  FontsManifest,
  FontSourceKind,
  LibrariesManifest,
  LibraryCategory,
  LibraryDetectionVia,
  LiftedSectionMeta,
  LiftSectionOptions,
  LiftSectionResult,
  SectionMotionToken,
  SlimComponentRecord,
  SlimComponentsFile,
  SlimMetaFile,
} from './types/wunderkammer.js';
