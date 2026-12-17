import type { ComputedNode } from './ir.js';
import type { DistilledSite } from './distill.js';

export interface GeneratedFile {
  path: string;
  content: string;
  kind: 'tsx' | 'css' | 'ts' | 'html' | 'json' | 'svg' | 'glsl';
}

export interface NeutralizationAudit {
  passed: boolean;
  verbatimThreeGramMatches: Array<{ file: string; trigram: string }>;
  externalUrlLeaks: Array<{ file: string; url: string }>;
  binaryAssetLeaks: Array<{ file: string; detail: string }>;
  checkedFiles: number;
  checkedSourceWords: number;
}

export interface CalibrationNodePatch {
  nodeId: string;
  cssDeclarations: Record<string, string>;
  reason: string;
}

/** Map: breakpointName -> nodeId -> CalibrationNodePatch */
export type CalibrationPatchMap = Record<string, Record<string, CalibrationNodePatch>>;

export interface SnapshotRenderOutput {
  html: string;
  breakpointsApplied: string[];
  nodeCount: number;
  /** True only when 100% regenerated from distilled IR without source markup lifting */
  regeneratedFromIR: true;
}

export interface LiftResult {
  snapshot: SnapshotRenderOutput;
  skeletonFiles: GeneratedFile[];
  neutralizationAudit: NeutralizationAudit;
  providerUsed: string;
}

export interface LifterMultimodalInput {
  distilled: DistilledSite;
  screenshotRegions: Array<{
    bandId: string;
    role: string;
    pngBase64: string;
    domSummary: string;
  }>;
}

export interface SemanticNamingSuggestion {
  componentNames: Record<string, string>;
  bandRoles: Record<string, string>;
  rationale?: string;
}

export interface LifterLLMProvider {
  readonly name: string;
  suggestSemantics(input: LifterMultimodalInput): Promise<SemanticNamingSuggestion>;
}

export interface LiftOptions {
  llmProvider?: LifterLLMProvider;
  calibrationPatches?: CalibrationPatchMap;
  /** Optional raw visible text corpus for strict neutralization auditing */
  originalVisibleTexts?: string[];
  originalOrigin?: string;
  /** Optional node map override by breakpoint for calibration */
  breakpointTrees?: Record<string, ComputedNode>;
}
