import type { ComputedNode, StateDelta } from '../../types/ir.js';
import type { ColorToken, DesignTokenSystem } from '../../types/tokens.js';
import { oklchDistance } from '../distill/color-tokens.js';
import { parseCssColor, parsePx, rgbaToOklch } from '../normalize/style-normalizer.js';

function nearestColorToken(cssColor: string, tokens: DesignTokenSystem): ColorToken | null {
  const rgba = parseCssColor(cssColor);
  if (!rgba || rgba.a < 0.05) return null;
  const oklch = rgbaToOklch(rgba);
  let best: ColorToken | null = null;
  let bestDist = Infinity;
  for (const tok of tokens.palette.tokens) {
    const d = oklchDistance(oklch, tok.oklch);
    if (d < bestDist && d <= 12) {
      bestDist = d;
      best = tok;
    }
  }
  return best;
}

function tokenToTailwindName(role: string): string {
  return role.replace(/\./g, '-');
}

function nearestSpacingStep(px: number, tokens: DesignTokenSystem): string | null {
  if (px <= 0) return null;
  const twScale = [0, 1, 2, 4, 6, 8, 10, 12, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96];
  let best = 0;
  let bestDiff = Infinity;
  for (const candidate of twScale) {
    const diff = Math.abs(px - candidate);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = candidate;
    }
  }
  if (bestDiff <= Math.max(2, tokens.spacing.baseQuantumPx * 0.5)) {
    const twUnit = best / 4;
    return Number.isInteger(twUnit) ? String(twUnit) : `[${px}px]`;
  }
  return `[${Math.round(px)}px]`;
}

function nearestTextSizeClass(fontSizePx: number): string {
  if (fontSizePx >= 56) return 'text-6xl';
  if (fontSizePx >= 44) return 'text-5xl';
  if (fontSizePx >= 34) return 'text-4xl';
  if (fontSizePx >= 28) return 'text-3xl';
  if (fontSizePx >= 22) return 'text-2xl';
  if (fontSizePx >= 19) return 'text-xl';
  if (fontSizePx >= 17) return 'text-lg';
  if (fontSizePx >= 15) return 'text-base';
  if (fontSizePx >= 13) return 'text-sm';
  return 'text-xs';
}

function nearestFontWeightClass(weight: number): string {
  if (weight >= 800) return 'font-extrabold';
  if (weight >= 700) return 'font-bold';
  if (weight >= 600) return 'font-semibold';
  if (weight >= 500) return 'font-medium';
  return 'font-normal';
}

function nearestRadiusClass(px: number): string | null {
  if (px <= 0) return null;
  if (px >= 999) return 'rounded-full';
  if (px >= 20) return 'rounded-2xl';
  if (px >= 12) return 'rounded-xl';
  if (px >= 7) return 'rounded-lg';
  if (px >= 4) return 'rounded-md';
  return 'rounded-sm';
}

export function mapNodeToTailwindClasses(
  node: ComputedNode,
  tokens: DesignTokenSystem,
  stateDeltas: StateDelta[] = [],
): string {
  const classes: string[] = [];
  const s = node.styles;

  // Display & Layout
  if (s.display.includes('grid')) {
    classes.push('grid');
    const cols = s.gridTemplateColumns.split(/\s+/).filter((t) => t && t !== 'none').length;
    if (cols >= 2 && cols <= 6) {
      classes.push('grid-cols-1', `md:grid-cols-${Math.min(cols, 2)}`, `lg:grid-cols-${cols}`);
    }
  } else if (s.display.includes('flex')) {
    classes.push(s.display.includes('inline') ? 'inline-flex' : 'flex');
    if (s.flexDirection === 'column') classes.push('flex-col');
    else if (s.flexDirection === 'row') classes.push('flex-row');
    if (s.flexWrap === 'wrap') classes.push('flex-wrap');
    if (s.justifyContent === 'space-between') classes.push('justify-between');
    else if (s.justifyContent === 'center') classes.push('justify-center');
    if (s.alignItems === 'center') classes.push('items-center');
    else if (s.alignItems === 'flex-start' || s.alignItems === 'start') classes.push('items-start');
  } else if (s.display === 'inline-block') {
    classes.push('inline-block');
  }

  // Gap
  const gapPx = Math.max(parsePx(s.rowGap, 0), parsePx(s.columnGap, 0));
  const gapStep = nearestSpacingStep(gapPx, tokens);
  if (gapStep) classes.push(`gap-${gapStep}`);

  // Padding
  const pt = parsePx(s.paddingTop, 0);
  const pr = parsePx(s.paddingRight, 0);
  const pb = parsePx(s.paddingBottom, 0);
  const pl = parsePx(s.paddingLeft, 0);
  if (pt === pb && pr === pl && pt === pr && pt > 0) {
    const step = nearestSpacingStep(pt, tokens);
    if (step) classes.push(`p-${step}`);
  } else {
    if (pt === pb && pt > 0) {
      const sy = nearestSpacingStep(pt, tokens);
      if (sy) classes.push(`py-${sy}`);
    } else {
      if (pt > 0) classes.push(`pt-${nearestSpacingStep(pt, tokens)}`);
      if (pb > 0) classes.push(`pb-${nearestSpacingStep(pb, tokens)}`);
    }
    if (pl === pr && pl > 0) {
      const sx = nearestSpacingStep(pl, tokens);
      if (sx) classes.push(`px-${sx}`);
    } else {
      if (pl > 0) classes.push(`pl-${nearestSpacingStep(pl, tokens)}`);
      if (pr > 0) classes.push(`pr-${nearestSpacingStep(pr, tokens)}`);
    }
  }

  // Colors
  const bgTok = nearestColorToken(s.backgroundColor, tokens);
  if (bgTok) {
    classes.push(`bg-${tokenToTailwindName(bgTok.role)}`);
  }
  if (node.directText.length > 0) {
    const fgTok = nearestColorToken(s.color, tokens);
    if (fgTok) {
      classes.push(`text-${tokenToTailwindName(fgTok.role)}`);
    }
    const fontSize = parsePx(s.fontSize, 16);
    classes.push(nearestTextSizeClass(fontSize));
    const weight = parseInt(s.fontWeight, 10) || 400;
    classes.push(nearestFontWeightClass(weight));
    if (s.textAlign === 'center') classes.push('text-center');
  }

  // Border & Radius & Shadow
  const bw = parsePx(s.borderTopWidth, 0);
  if (s.borderTopStyle !== 'none' && bw > 0) {
    classes.push('border');
    const bTok = nearestColorToken(s.borderTopColor, tokens);
    if (bTok) classes.push(`border-${tokenToTailwindName(bTok.role)}`);
  }
  const rad = nearestRadiusClass(parsePx(s.borderTopLeftRadius, 0));
  if (rad) classes.push(rad);
  if (s.boxShadow && s.boxShadow !== 'none') classes.push('shadow-md');

  // Interaction states
  const hoverDelta = stateDeltas.find((d) => d.nodeId === node.id && d.pseudoState === 'hover');
  if (hoverDelta) {
    if (hoverDelta.changes.backgroundColor) {
      const hTok = nearestColorToken(hoverDelta.changes.backgroundColor.after, tokens);
      classes.push(hTok ? `hover:bg-${tokenToTailwindName(hTok.role)}` : 'hover:opacity-90');
    }
    if (hoverDelta.changes.transform) {
      classes.push('hover:-translate-y-0.5');
    }
    if (hoverDelta.changes.boxShadow) {
      classes.push('hover:shadow-lg');
    }
    classes.push('transition-all');
  }

  const focusDelta = stateDeltas.find((d) => d.nodeId === node.id && d.pseudoState === 'focus');
  if (focusDelta) {
    classes.push('focus:outline-none', 'focus:ring-2');
  }

  return Array.from(new Set(classes)).join(' ');
}
