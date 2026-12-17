import type { ComputedNode } from '../../types/ir.js';
import type { CalibrationNodePatch, CalibrationPatchMap } from '../../types/lift.js';
import type { BreakpointVerification } from '../../types/verify.js';

function indexNodes(node: ComputedNode, map = new Map<string, ComputedNode>()): Map<string, ComputedNode> {
  map.set(node.id, node);
  for (const c of node.children) indexNodes(c, map);
  return map;
}

/**
 * Converts verification divergences (bounding-box IoU & dx/dy/dw/dh) into
 * progressive, targeted CSS calibration patches per breakpoint and iteration pass:
 * - Iteration 1: flow / box-sizing / padding / gap / typography line-height alignment
 * - Iteration 2: explicit width/height/grid-template-columns/flex sizing & margin tuning
 * - Iteration 3: residual offset/dimension pinning for persistent divergences
 */
export function generateCalibrationPatches(
  iteration: number,
  verifications: Record<string, BreakpointVerification>,
  breakpointRoots: Record<string, ComputedNode>,
  previousPatches: CalibrationPatchMap = {},
): CalibrationPatchMap {
  const next: CalibrationPatchMap = {};

  for (const [bpName, prevNodes] of Object.entries(previousPatches)) {
    next[bpName] = {};
    for (const [nid, patch] of Object.entries(prevNodes)) {
      next[bpName][nid] = {
        nodeId: nid,
        cssDeclarations: { ...patch.cssDeclarations },
        reason: patch.reason,
      };
    }
  }

  for (const [bpName, bv] of Object.entries(verifications)) {
    if (!next[bpName]) next[bpName] = {};
    const root = breakpointRoots[bpName];
    if (!root) continue;
    const nodeMap = indexNodes(root);

    for (const div of bv.divergences) {
      const origNode = nodeMap.get(div.nodeId);
      if (!origNode) continue;

      const existing: CalibrationNodePatch = next[bpName][div.nodeId] ?? {
        nodeId: div.nodeId,
        cssDeclarations: {},
        reason: '',
      };
      const decls = existing.cssDeclarations;

      if (iteration <= 1) {
        // Pass 1: enforce box-sizing, explicit line-height, flex-shrink & padding
        decls['box-sizing'] = origNode.styles.boxSizing || 'border-box';
        if (origNode.styles.display !== 'inline') {
          decls['width'] = `${Math.round(origNode.rect.width * 100) / 100}px`;
          decls['min-height'] = `${Math.round(origNode.rect.height * 100) / 100}px`;
        }
        if (origNode.directText.length > 0) {
          decls['line-height'] = origNode.styles.lineHeight;
        }
        existing.reason = `Pass 1 flow & dimension alignment (${div.kind})`;
      } else if (iteration === 2) {
        // Pass 2: explicit grid/flex tracks, exact height, and overflow discipline
        if (origNode.styles.display.includes('grid') && origNode.styles.gridTemplateColumns !== 'none') {
          decls['grid-template-columns'] = origNode.styles.gridTemplateColumns;
        }
        if (origNode.styles.display !== 'inline') {
          decls['width'] = `${Math.round(origNode.rect.width * 100) / 100}px`;
          decls['height'] = `${Math.round(origNode.rect.height * 100) / 100}px`;
        }
        if (Math.abs(div.dy) > 3) {
          const baseMt = parseFloat(origNode.styles.marginTop) || 0;
          decls['margin-top'] = `${Math.round((baseMt - div.dy) * 100) / 100}px`;
        }
        existing.reason = `Pass 2 grid/flex & vertical offset calibration (${div.kind})`;
      } else {
        // Pass 3+: residual exact offset/dimension convergence
        if (origNode.styles.display !== 'inline') {
          decls['width'] = `${Math.round(origNode.rect.width * 100) / 100}px`;
          decls['height'] = `${Math.round(origNode.rect.height * 100) / 100}px`;
        }
        if (Math.abs(div.dx) > 2 || Math.abs(div.dy) > 2) {
          decls['position'] = origNode.styles.position === 'static' ? 'relative' : origNode.styles.position;
          if (origNode.styles.position === 'static' || origNode.styles.position === 'relative') {
            const curLeft = parseFloat(decls['left'] || '0') || 0;
            const curTop = parseFloat(decls['top'] || '0') || 0;
            decls['left'] = `${Math.round((curLeft - div.dx) * 100) / 100}px`;
            decls['top'] = `${Math.round((curTop - div.dy) * 100) / 100}px`;
          }
        }
        existing.reason = `Pass ${iteration} residual convergence (${div.kind})`;
      }

      next[bpName][div.nodeId] = existing;
    }
  }

  return next;
}
