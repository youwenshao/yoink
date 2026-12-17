import type { Rect } from './ir.js';
import type { CalibrationPatchMap } from './lift.js';

export type DivergenceKind =
  | 'vertical-drift'
  | 'horizontal-drift'
  | 'dimension-mismatch'
  | 'missing-node'
  | 'height-mismatch';

export interface BoxDivergence {
  nodeId: string;
  tag: string;
  kind: DivergenceKind;
  originalRect: Rect;
  reconstructedRect: Rect | null;
  iou: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export interface BreakpointVerification {
  breakpoint: string;
  width: number;
  height: number;
  originalPageHeight: number;
  reconstructedPageHeight: number;
  ssim: number;
  luminanceSsim: number;
  heightRatio: number;
  medianIoU: number;
  meanIoU: number;
  matchedBoxes: number;
  totalBoxes: number;
  divergences: BoxDivergence[];
  hermetic: boolean;
  blockedExternalRequests: string[];
  originalPngBase64: string;
  reconstructedPngBase64: string;
  diffHeatmapPngBase64: string;
}

export interface IterationRecord {
  iteration: number;
  breakpoints: Record<string, Omit<BreakpointVerification, 'originalPngBase64' | 'reconstructedPngBase64' | 'diffHeatmapPngBase64'>>;
  minSsim: number;
  meanSsim: number;
  minMedianIoU: number;
  patchesAppliedCount: number;
}

export interface VerificationOptions {
  minSsim?: number;
  minMedianIoU?: number;
  maxIterations?: number;
  executablePath?: string;
  breakpoints?: string[];
}

export interface VerificationReport {
  converged: boolean;
  reason: string;
  iterationsRun: number;
  thresholds: {
    minSsim: number;
    minMedianIoU: number;
    maxIterations: number;
  };
  finalBreakpoints: Record<string, BreakpointVerification>;
  history: IterationRecord[];
  bestPatches: CalibrationPatchMap;
  finalSnapshotHtml: string;
  hermetic: boolean;
  allBlockedRequests: string[];
}
