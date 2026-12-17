import type { ComputedNode, Rect } from '../../types/ir.js';
import type { BoxDivergence, DivergenceKind } from '../../types/verify.js';

export function computeRectIoU(a: Rect, b: Rect): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.width, b.x + b.width);
  const y1 = Math.min(a.y + a.height, b.y + b.height);

  const interW = Math.max(0, x1 - x0);
  const interH = Math.max(0, y1 - y0);
  const inter = interW * interH;

  const areaA = Math.max(0, a.width) * Math.max(0, a.height);
  const areaB = Math.max(0, b.width) * Math.max(0, b.height);
  const union = areaA + areaB - inter;

  if (union <= 0) return areaA === 0 && areaB === 0 ? 1 : 0;
  return Math.round((inter / union) * 10000) / 10000;
}

function collectVisibleBoxNodes(
  node: ComputedNode,
  out: Array<{ id: string; tag: string; rect: Rect }> = [],
): Array<{ id: string; tag: string; rect: Rect }> {
  if (
    node.isVisible &&
    node.tag !== 'body' &&
    node.rect.width >= 4 &&
    node.rect.height >= 4
  ) {
    out.push({ id: node.id, tag: node.tag, rect: node.rect });
  }
  for (const child of node.children) {
    collectVisibleBoxNodes(child, out);
  }
  return out;
}

function classifyDivergence(
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): DivergenceKind {
  if (Math.abs(dy) >= Math.abs(dx) && Math.abs(dy) >= Math.abs(dw) && Math.abs(dy) >= Math.abs(dh)) {
    return 'vertical-drift';
  }
  if (Math.abs(dx) >= Math.abs(dw) && Math.abs(dx) >= Math.abs(dh)) {
    return 'horizontal-drift';
  }
  return 'dimension-mismatch';
}

export interface BoxDiffSummary {
  medianIoU: number;
  meanIoU: number;
  matchedBoxes: number;
  totalBoxes: number;
  divergences: BoxDivergence[];
}

export function diffBoundingBoxes(
  originalRoot: ComputedNode,
  reconstructedBoxes: Record<string, Rect>,
  iouDivergenceThreshold = 0.85,
): BoxDiffSummary {
  const origNodes = collectVisibleBoxNodes(originalRoot);
  const ious: number[] = [];
  const divergences: BoxDivergence[] = [];
  let matchedBoxes = 0;

  for (const item of origNodes) {
    const recon = reconstructedBoxes[item.id];
    if (!recon) {
      ious.push(0);
      divergences.push({
        nodeId: item.id,
        tag: item.tag,
        kind: 'missing-node',
        originalRect: item.rect,
        reconstructedRect: null,
        iou: 0,
        dx: 0,
        dy: 0,
        dw: -item.rect.width,
        dh: -item.rect.height,
      });
      continue;
    }

    matchedBoxes++;
    const iou = computeRectIoU(item.rect, recon);
    ious.push(iou);

    const dx = Math.round((recon.x - item.rect.x) * 100) / 100;
    const dy = Math.round((recon.y - item.rect.y) * 100) / 100;
    const dw = Math.round((recon.width - item.rect.width) * 100) / 100;
    const dh = Math.round((recon.height - item.rect.height) * 100) / 100;

    if (iou < iouDivergenceThreshold || Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      divergences.push({
        nodeId: item.id,
        tag: item.tag,
        kind: classifyDivergence(dx, dy, dw, dh),
        originalRect: item.rect,
        reconstructedRect: recon,
        iou,
        dx,
        dy,
        dw,
        dh,
      });
    }
  }

  const sorted = [...ious].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const medianIoU =
    sorted.length === 0
      ? 1
      : sorted.length % 2 === 1
        ? sorted[mid]
        : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10000) / 10000;

  const meanIoU =
    ious.length === 0
      ? 1
      : Math.round((ious.reduce((a, b) => a + b, 0) / ious.length) * 10000) / 10000;

  // Sort worst divergences first
  divergences.sort((a, b) => a.iou - b.iou);

  return {
    medianIoU,
    meanIoU,
    matchedBoxes,
    totalBoxes: origNodes.length,
    divergences,
  };
}
