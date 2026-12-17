import type { ComputedNode, NormalizedStyleValues, OKLCH, RGBA } from '../../types/ir.js';
import type { ContentAddressedAssetStore } from './asset-store.js';

const NAMED_COLORS: Record<string, [number, number, number, number]> = {
  transparent: [0, 0, 0, 0],
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  red: [255, 0, 0, 1],
  green: [0, 128, 0, 1],
  blue: [0, 0, 255, 1],
  gray: [128, 128, 128, 1],
  grey: [128, 128, 128, 1],
};

export function parseCssColor(raw: string | undefined | null): RGBA | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (!s || s === 'none' || s === 'inherit' || s === 'initial' || s === 'unset') return null;

  if (s in NAMED_COLORS) {
    const [r, g, b, a] = NAMED_COLORS[s];
    return { r, g, b, a };
  }

  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return { r, g, b, a };
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return { r, g, b, a };
    }
  }

  const rgbMatch = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+%?))?\s*\)$/.exec(s);
  if (rgbMatch) {
    const r = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[1]))));
    const g = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[2]))));
    const b = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[3]))));
    let a = 1;
    if (rgbMatch[4] !== undefined) {
      a = rgbMatch[4].endsWith('%') ? Number(rgbMatch[4].slice(0, -1)) / 100 : Number(rgbMatch[4]);
    }
    return { r, g, b, a: Math.max(0, Math.min(1, a)) };
  }

  const hslMatch = /^hsla?\(\s*([\d.]+)[,\s]+([\d.]+)%[,\s]+([\d.]+)%(?:[,/\s]+([\d.]+%?))?\s*\)$/.exec(s);
  if (hslMatch) {
    const h = ((Number(hslMatch[1]) % 360) + 360) % 360;
    const sat = Number(hslMatch[2]) / 100;
    const lig = Number(hslMatch[3]) / 100;
    let a = 1;
    if (hslMatch[4] !== undefined) {
      a = hslMatch[4].endsWith('%') ? Number(hslMatch[4].slice(0, -1)) / 100 : Number(hslMatch[4]);
    }
    const c = (1 - Math.abs(2 * lig - 1)) * sat;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = lig - c / 2;
    let r1 = 0, g1 = 0, b1 = 0;
    if (h < 60) [r1, g1, b1] = [c, x, 0];
    else if (h < 120) [r1, g1, b1] = [x, c, 0];
    else if (h < 180) [r1, g1, b1] = [0, c, x];
    else if (h < 240) [r1, g1, b1] = [0, x, c];
    else if (h < 300) [r1, g1, b1] = [x, 0, c];
    else [r1, g1, b1] = [c, 0, x];
    return {
      r: Math.round((r1 + m) * 255),
      g: Math.round((g1 + m) * 255),
      b: Math.round((b1 + m) * 255),
      a: Math.max(0, Math.min(1, a)),
    };
  }

  return null;
}

export function rgbaToHex(c: RGBA): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  if (c.a < 0.999) {
    return `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}${toHex(c.a * 255)}`;
  }
  return `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}`;
}

function srgbToLinear(channel255: number): number {
  const c = channel255 / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Converts sRGB RGBA to perceptual OKLCH color space (Björn Ottosson's OKLab).
 */
export function rgbaToOklch(c: RGBA): OKLCH {
  const r = srgbToLinear(c.r);
  const g = srgbToLinear(c.g);
  const b = srgbToLinear(c.b);

  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const bLab = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;

  const C = Math.sqrt(a * a + bLab * bLab);
  let H = (Math.atan2(bLab, a) * 180) / Math.PI;
  if (H < 0) H += 360;

  return {
    l: Math.round(L * 10000) / 10000,
    c: Math.round(C * 10000) / 10000,
    h: C < 0.0001 ? 0 : Math.round(H * 100) / 100,
    a: c.a,
  };
}

export function parsePx(raw: string | undefined | null, fallback = 0): number {
  if (!raw) return fallback;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === 'normal' || trimmed === 'auto' || trimmed === 'none') return fallback;
  if (trimmed.endsWith('px')) {
    const n = parseFloat(trimmed.slice(0, -2));
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : fallback;
  }
  const n = parseFloat(trimmed);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : fallback;
}

export function parseFontWeight(raw: string | undefined | null): number {
  if (!raw) return 400;
  const s = raw.trim().toLowerCase();
  if (s === 'normal') return 400;
  if (s === 'bold') return 700;
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : 400;
}

export function normalizeNodeStyles(node: ComputedNode): NormalizedStyleValues {
  const s = node.styles;
  const fontSizePx = parsePx(s.fontSize, 16);
  const lineHeightPx =
    s.lineHeight === 'normal' ? Math.round(fontSizePx * 1.4 * 100) / 100 : parsePx(s.lineHeight, fontSizePx * 1.4);

  const colorRgba = parseCssColor(s.color);
  const backgroundColorRgba = parseCssColor(s.backgroundColor);
  const borderTopColorRgba = parseCssColor(s.borderTopColor);

  return {
    fontSizePx,
    lineHeightPx,
    fontWeightNum: parseFontWeight(s.fontWeight),
    letterSpacingPx: parsePx(s.letterSpacing, 0),
    paddingPx: [
      parsePx(s.paddingTop, 0),
      parsePx(s.paddingRight, 0),
      parsePx(s.paddingBottom, 0),
      parsePx(s.paddingLeft, 0),
    ],
    marginPx: [
      parsePx(s.marginTop, 0),
      parsePx(s.marginRight, 0),
      parsePx(s.marginBottom, 0),
      parsePx(s.marginLeft, 0),
    ],
    borderWidthPx: [
      s.borderTopStyle === 'none' ? 0 : parsePx(s.borderTopWidth, 0),
      s.borderRightStyle === 'none' ? 0 : parsePx(s.borderRightWidth, 0),
      s.borderBottomStyle === 'none' ? 0 : parsePx(s.borderBottomWidth, 0),
      s.borderLeftStyle === 'none' ? 0 : parsePx(s.borderLeftWidth, 0),
    ],
    borderRadiusPx: [
      parsePx(s.borderTopLeftRadius, 0),
      parsePx(s.borderTopRightRadius, 0),
      parsePx(s.borderBottomRightRadius, 0),
      parsePx(s.borderBottomLeftRadius, 0),
    ],
    rowGapPx: parsePx(s.rowGap, 0),
    columnGapPx: parsePx(s.columnGap, 0),
    opacityNum: Number.isFinite(parseFloat(s.opacity)) ? parseFloat(s.opacity) : 1,
    colorRgba,
    colorOklch: colorRgba ? rgbaToOklch(colorRgba) : null,
    backgroundColorRgba,
    backgroundColorOklch: backgroundColorRgba ? rgbaToOklch(backgroundColorRgba) : null,
    borderTopColorRgba,
  };
}

function extractCssUrl(backgroundImage: string): string | null {
  const m = /url\(\s*['"]?([^'")]+)['"]?\s*\)/.exec(backgroundImage);
  return m ? m[1] : null;
}

export function normalizeAndPruneTree(
  node: ComputedNode,
  store: ContentAddressedAssetStore,
): { node: ComputedNode | null; beforeCount: number; afterCount: number } {
  let beforeCount = 1;
  const prunedChildren: ComputedNode[] = [];

  for (const child of node.children) {
    const res = normalizeAndPruneTree(child, store);
    beforeCount += res.beforeCount;
    if (res.node) {
      prunedChildren.push(res.node);
    }
  }

  const hasVisibleContent =
    node.directText.length > 0 ||
    Boolean(node.svgMarkup) ||
    Boolean(node.imgSrc) ||
    Boolean(node.canvasId) ||
    node.tag === 'input' ||
    node.tag === 'textarea' ||
    node.tag === 'select' ||
    node.tag === 'hr';

  const bg = parseCssColor(node.styles.backgroundColor);
  const hasVisibleBox =
    (bg !== null && bg.a > 0) ||
    (node.styles.backgroundImage && node.styles.backgroundImage !== 'none') ||
    (node.styles.boxShadow && node.styles.boxShadow !== 'none') ||
    (node.styles.borderTopStyle !== 'none' && parsePx(node.styles.borderTopWidth, 0) > 0) ||
    (node.styles.borderBottomStyle !== 'none' && parsePx(node.styles.borderBottomWidth, 0) > 0);

  const hasZeroArea = node.rect.width <= 0 && node.rect.height <= 0;

  // Prune invisible or zero-area leaf nodes that neither hold content nor contribute layout children
  if (
    node.tag !== 'body' &&
    (!node.isVisible || (hasZeroArea && !hasVisibleContent && !hasVisibleBox)) &&
    prunedChildren.length === 0
  ) {
    return { node: null, beforeCount, afterCount: 0 };
  }

  const cloned: ComputedNode = {
    ...node,
    children: prunedChildren,
    normalizedStyles: normalizeNodeStyles(node),
  };

  // Content-hash and resolve inline/external media references without mutating raw URLs unnecessarily
  if (cloned.imgSrc) {
    const resolved = store.resolveUrl(cloned.imgSrc);
    if (resolved) {
      cloned.imgAssetHash = resolved;
    }
  }

  if (cloned.styles.backgroundImage && cloned.styles.backgroundImage !== 'none') {
    const cssUrl = extractCssUrl(cloned.styles.backgroundImage);
    if (cssUrl) {
      const resolved = store.resolveUrl(cssUrl);
      if (resolved) {
        cloned.backgroundAssetHash = resolved;
      }
    }
  }

  if (cloned.svgMarkup) {
    store.addSvgMarkup(cloned.svgMarkup);
  }

  let afterCount = 1;
  for (const c of prunedChildren) {
    afterCount += countNodes(c);
  }

  return { node: cloned, beforeCount, afterCount };
}

function countNodes(n: ComputedNode): number {
  let c = 1;
  for (const child of n.children) {
    c += countNodes(child);
  }
  return c;
}
