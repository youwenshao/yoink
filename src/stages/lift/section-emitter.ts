import type { PageBand } from '../../types/distill.js';
import type {
  CapturedAnimation,
  ComputedNode,
  Rect,
  StateDelta,
} from '../../types/ir.js';
import type { GeneratedFile } from '../../types/lift.js';
import type { DesignTokenSystem } from '../../types/tokens.js';
import type { LiftedSectionMeta, SectionMotionToken } from '../../types/wunderkammer.js';
import { generateNeutralPlaceholder } from './neutralizer.js';
import { mapNodeToTailwindClasses } from './tailwind-mapper.js';

const MAX_DEPTH = 8;
const MAX_VISIBLE_NODES = 120;
const MAX_TSX_BYTES = 8 * 1024;

const VOID_TAGS = new Set(['img', 'input', 'br', 'hr', 'meta', 'link', 'source', 'area', 'col', 'embed', 'wbr']);
const MEDIA_TAGS = new Set(['img', 'picture', 'video', 'svg', 'canvas', 'iframe']);

export interface SectionEmitInput {
  band: PageBand;
  root: ComputedNode;
  tokens: DesignTokenSystem;
  animations: CapturedAnimation[];
  stateDeltas: StateDelta[];
}

interface EmitBudget {
  remainingNodes: number;
}

function escapeJsxText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\{/g, '&#123;')
    .replace(/\}/g, '&#125;');
}

function sanitizeTag(tag: string): string {
  const lower = tag.toLowerCase();
  if (/^[a-z][a-z0-9-]*$/.test(lower)) return lower;
  return 'div';
}

function semanticTagForBand(band: PageBand, node: ComputedNode): string {
  if (band.role === 'header' || node.tag === 'header' || node.tag === 'nav') return node.tag === 'nav' ? 'nav' : 'header';
  if (band.role === 'footer' || node.tag === 'footer') return 'footer';
  if (node.tag === 'nav') return 'nav';
  if (node.tag === 'main') return 'main';
  return 'section';
}

function collectNodeIds(node: ComputedNode, out: Set<string>): void {
  out.add(node.id);
  for (const child of node.children) collectNodeIds(child, out);
}

export function findNodeById(root: ComputedNode, id: string): ComputedNode | null {
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findNodeById(child, id);
    if (found) return found;
  }
  return null;
}

export function resolveBandRoot(root: ComputedNode, band: PageBand): ComputedNode {
  for (const id of band.domRootNodeIds) {
    const found = findNodeById(root, id);
    if (found) return found;
  }
  return root;
}

function placeholderKindForNode(node: ComputedNode): 'title' | 'description' | 'badge' | 'action' | 'label' | 'brand' {
  if (/^h[1-3]$/.test(node.tag)) return 'title';
  if (node.tag === 'p') return 'description';
  if (node.tag === 'button' || node.role === 'button') return 'action';
  if (node.semanticHints.includes('badge') || node.semanticHints.includes('pill')) return 'badge';
  if (node.semanticHints.includes('logo') || node.tag === 'header') return 'brand';
  return 'label';
}

function neutralizeText(node: ComputedNode, seed: number): string {
  const words = node.directText.trim().split(/\s+/).filter(Boolean);
  return generateNeutralPlaceholder(
    placeholderKindForNode(node),
    Math.max(1, words.length),
    Math.max(8, node.directText.trim().length),
    seed,
  );
}

function mediaSlotJsx(node: ComputedNode, className: string, indent: string): string {
  const aspect =
    node.rect.height > 0 ? Math.round((node.rect.width / node.rect.height) * 100) / 100 : 1.5;
  return `${indent}<div className="${className} overflow-hidden bg-surface-muted" data-media-slot="true" style={{ aspectRatio: '${aspect}' }} aria-label="Media Slot" />`;
}

function emitNodeJsx(
  node: ComputedNode,
  tokens: DesignTokenSystem,
  stateDeltas: StateDelta[],
  depth: number,
  seed: number,
  budget: EmitBudget,
  indent: string,
): string | null {
  if (!node.isVisible || budget.remainingNodes <= 0) return null;
  budget.remainingNodes -= 1;

  const className = mapNodeToTailwindClasses(node, tokens, stateDeltas).trim();
  const tag = sanitizeTag(node.tag === 'body' ? 'div' : node.tag);

  if (MEDIA_TAGS.has(node.tag) || node.imgSrc || node.canvasId) {
    return mediaSlotJsx(node, className, indent);
  }

  const childIndent = `${indent}  `;
  const childLines: string[] = [];
  if (depth < MAX_DEPTH) {
    node.children.forEach((child, idx) => {
      const rendered = emitNodeJsx(child, tokens, stateDeltas, depth + 1, seed + idx * 11 + 3, budget, childIndent);
      if (rendered) childLines.push(rendered);
    });
  }

  const text = node.directText.trim() ? escapeJsxText(neutralizeText(node, seed + node.directText.length)) : '';

  if (VOID_TAGS.has(tag)) {
    return `${indent}<${tag}${className ? ` className="${className}"` : ''} />`;
  }

  if (!text && childLines.length === 0) {
    return `${indent}<${tag}${className ? ` className="${className}"` : ''} />`;
  }

  if (childLines.length === 0) {
    return `${indent}<${tag}${className ? ` className="${className}"` : ''}>${text}</${tag}>`;
  }

  const open = `${indent}<${tag}${className ? ` className="${className}"` : ''}>`;
  const textLine = text ? [`${childIndent}${text}`] : [];
  return [open, ...textLine, ...childLines, `${indent}</${tag}>`].join('\n');
}

function componentNameForBand(band: PageBand): string {
  const raw = `${band.role}-${band.id}`
    .replace(/[^a-zA-Z0-9]+(.)/g, (_, ch: string) => ch.toUpperCase())
    .replace(/[^a-zA-Z0-9]/g, '');
  const pascal = raw ? raw[0].toUpperCase() + raw.slice(1) : 'Band';
  return `${pascal}Section`;
}

function emitTsx(band: PageBand, bandRoot: ComputedNode, input: SectionEmitInput, nodeCap: number): string {
  const budget: EmitBudget = { remainingNodes: nodeCap };
  const wrapperTag = semanticTagForBand(band, bandRoot);
  const inner = emitNodeJsx(bandRoot, input.tokens, input.stateDeltas, 0, band.index * 17 + 5, budget, '      ');
  const body = inner ?? `      <div className="w-full" />`;
  const name = componentNameForBand(band);
  const rootTag = sanitizeTag(bandRoot.tag);
  const useRootAsWrapper = rootTag === wrapperTag || bandRoot.tag === 'header' || bandRoot.tag === 'footer' || bandRoot.tag === 'nav' || bandRoot.tag === 'section';

  if (useRootAsWrapper && inner) {
    const annotated = inner.replace(
      /^(\s*)<([a-z0-9-]+)([^>]*)>/,
      `$1<$2 data-band="${band.role}" data-band-id="${band.id}"$3>`,
    );
    return `import React from 'react';

export const ${name}: React.FC = () => {
  return (
${annotated}
  );
};

export default ${name};
`;
  }

  return `import React from 'react';

export const ${name}: React.FC = () => {
  return (
    <${wrapperTag} data-band="${band.role}" data-band-id="${band.id}" className="w-full">
${body}
    </${wrapperTag}>
  );
};

export default ${name};
`;
}

function typographyRolesForSubtree(root: ComputedNode, tokens: DesignTokenSystem): string[] {
  const roles = new Set<string>();
  const walk = (node: ComputedNode) => {
    if (node.isVisible && node.directText.trim()) {
      const size = node.normalizedStyles?.fontSizePx ?? (parseFloat(node.styles.fontSize) || 16);
      let bestRole: string | null = null;
      let bestDiff = Infinity;
      for (const style of tokens.typography.styles) {
        const diff = Math.abs(style.fontSizePx - size);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestRole = String(style.role);
        }
      }
      if (bestRole && bestDiff <= 4) roles.add(bestRole);
    }
    for (const child of node.children) walk(child);
  };
  walk(root);
  return Array.from(roles);
}

function subtreeHasTransition(root: ComputedNode): boolean {
  const duration = root.styles.transitionDuration || '0s';
  if (duration !== '0s' && duration !== '0ms' && root.styles.transitionProperty !== 'none') {
    return true;
  }
  return root.children.some(subtreeHasTransition);
}

function motionForSubtree(
  root: ComputedNode,
  ids: Set<string>,
  animations: CapturedAnimation[],
  tokens: DesignTokenSystem,
): SectionMotionToken[] {
  const out: SectionMotionToken[] = [];
  for (const anim of animations) {
    if (!ids.has(anim.nodeId)) continue;
    out.push({
      id: anim.id,
      name: anim.animationName || anim.id,
      durationMs: anim.durationMs,
      easing: anim.easing,
      kind: 'keyframe',
      nodeId: anim.nodeId,
    });
  }
  if (subtreeHasTransition(root)) {
    for (const token of tokens.motion.tokens) {
      if (token.kind === 'transition') {
        out.push({
          id: token.id,
          name: token.name,
          durationMs: token.durationMs,
          easing: token.easing,
          kind: 'transition',
        });
      }
    }
  }
  return out;
}

export function emitLiftedSection(input: SectionEmitInput): {
  tsx: GeneratedFile;
  meta: LiftedSectionMeta;
  json: GeneratedFile;
} {
  const bandRoot = resolveBandRoot(input.root, input.band);
  let nodeCap = MAX_VISIBLE_NODES;
  let tsxContent = emitTsx(input.band, bandRoot, input, nodeCap);
  while (Buffer.byteLength(tsxContent, 'utf8') > MAX_TSX_BYTES && nodeCap > 12) {
    nodeCap = Math.max(12, Math.floor(nodeCap * 0.7));
    tsxContent = emitTsx(input.band, bandRoot, input, nodeCap);
  }

  const ids = new Set<string>();
  collectNodeIds(bandRoot, ids);
  const interaction_states = input.stateDeltas.filter(
    (delta) =>
      ids.has(delta.nodeId) &&
      (delta.pseudoState === 'hover' || delta.pseudoState === 'focus' || delta.pseudoState === 'active'),
  );

  const meta: LiftedSectionMeta = {
    band_id: input.band.id,
    role: input.band.role,
    rect: input.band.rect,
    column_count: input.band.columnCount,
    typography_roles: typographyRolesForSubtree(bandRoot, input.tokens),
    motion: motionForSubtree(bandRoot, ids, input.animations, input.tokens),
    interaction_states,
  };

  return {
    tsx: {
      path: `sections/${input.band.id}.tsx`,
      kind: 'tsx',
      content: tsxContent,
    },
    meta,
    json: {
      path: `sections/${input.band.id}.json`,
      kind: 'json',
      content: JSON.stringify(meta, null, 2),
    },
  };
}

export function selectBands(bands: PageBand[], selectors: string[]): PageBand[] {
  const requested = selectors.length > 0 ? selectors : ['hero'];
  if (requested.some((s) => s.toLowerCase() === 'all')) return bands;

  const selected: PageBand[] = [];
  const seen = new Set<string>();

  const matches = (band: PageBand, selector: string): boolean => {
    const sel = selector.toLowerCase();
    if (band.id.toLowerCase() === sel) return true;
    if (band.role.toLowerCase() === sel) return true;
    if ((sel === 'nav' || sel === 'navbar' || sel === 'header') && (band.role === 'header' || band.layoutKind === 'nav-bar')) {
      return true;
    }
    if (sel === 'footer' && band.role === 'footer') return true;
    return false;
  };

  for (const selector of requested) {
    for (const band of bands) {
      if (matches(band, selector) && !seen.has(band.id)) {
        seen.add(band.id);
        selected.push(band);
      }
    }
  }
  return selected;
}

export function bandCropRect(band: PageBand, pageWidth: number, pageHeight: number): Rect {
  return {
    x: Math.max(0, band.rect.x),
    y: Math.max(0, band.rect.y),
    width: Math.max(1, Math.min(band.rect.width || pageWidth, pageWidth)),
    height: Math.max(1, Math.min(band.rect.height, 900, Math.max(1, pageHeight - band.rect.y))),
  };
}

export function collectSubtreeIds(root: ComputedNode): Set<string> {
  const ids = new Set<string>();
  collectNodeIds(root, ids);
  return ids;
}
