import type { ComputedNode, OKLCH, RGBA } from '../../types/ir.js';
import type { ColorToken, ContrastPair, PaletteRoleName, PaletteRoles } from '../../types/tokens.js';
import { parseCssColor, rgbaToHex, rgbaToOklch } from '../normalize/style-normalizer.js';

interface ColorObservation {
  rgba: RGBA;
  oklch: OKLCH;
  hex: string;
  weight: number;
  context: 'background' | 'text' | 'border' | 'interactive';
}

interface ColorCluster {
  representative: ColorObservation;
  totalWeight: number;
  usageCount: number;
  contexts: Set<'background' | 'text' | 'border' | 'interactive'>;
  contextWeights: Record<'background' | 'text' | 'border' | 'interactive', number>;
}

/** Perceptual OKLab Euclidean distance (scaled 0..100 roughly akin to deltaE). */
export function oklchDistance(a: OKLCH, b: OKLCH): number {
  const aRad = (a.h * Math.PI) / 180;
  const bRad = (b.h * Math.PI) / 180;
  const a1 = a.c * Math.cos(aRad);
  const b1 = a.c * Math.sin(aRad);
  const a2 = b.c * Math.cos(bRad);
  const b2 = b.c * Math.sin(bRad);

  const dl = a.l - b.l;
  const da = a1 - a2;
  const db = b1 - b2;
  return Math.sqrt(dl * dl + da * da + db * db) * 100;
}

export function relativeLuminance(c: RGBA): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

export function wcagContrastRatio(fg: RGBA, bg: RGBA): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

function collectColorObservations(node: ComputedNode, out: ColorObservation[]): void {
  if (!node.isVisible) return;

  const area = Math.max(1, node.rect.width * node.rect.height);
  const isInteractive =
    node.tag === 'button' || node.tag === 'a' || node.role === 'button' || node.styles.cursor === 'pointer';

  const bgRgba = node.normalizedStyles?.backgroundColorRgba ?? parseCssColor(node.styles.backgroundColor);
  if (bgRgba && bgRgba.a >= 0.08) {
    const ctx: ColorObservation['context'] = isInteractive ? 'interactive' : 'background';
    out.push({
      rgba: bgRgba,
      oklch: rgbaToOklch(bgRgba),
      hex: rgbaToHex(bgRgba),
      weight: isInteractive ? Math.max(200, Math.sqrt(area) * 4) : Math.min(area, 500000),
      context: ctx,
    });
  }

  if (node.directText.length > 0) {
    const fgRgba = node.normalizedStyles?.colorRgba ?? parseCssColor(node.styles.color);
    if (fgRgba && fgRgba.a >= 0.08) {
      out.push({
        rgba: fgRgba,
        oklch: rgbaToOklch(fgRgba),
        hex: rgbaToHex(fgRgba),
        weight: Math.max(10, node.directText.length * 8),
        context: 'text',
      });
    }
  }

  const borderW = node.normalizedStyles?.borderWidthPx[0] ?? 0;
  if (borderW > 0) {
    const bRgba = node.normalizedStyles?.borderTopColorRgba ?? parseCssColor(node.styles.borderTopColor);
    if (bRgba && bRgba.a >= 0.08) {
      out.push({
        rgba: bRgba,
        oklch: rgbaToOklch(bRgba),
        hex: rgbaToHex(bRgba),
        weight: Math.max(10, (node.rect.width + node.rect.height) * 0.5),
        context: 'border',
      });
    }
  }

  for (const child of node.children) {
    collectColorObservations(child, out);
  }
}

export function extractColorTokens(roots: ComputedNode[], deltaEThreshold = 4.0): PaletteRoles {
  const observations: ColorObservation[] = [];
  for (const root of roots) {
    collectColorObservations(root, observations);
  }

  // Cluster colors greedily by perceptual OKLab distance.
  // Use a tighter lightness threshold for near-neutral surfaces/borders so
  // #ffffff and #f8fafc remain distinct surface hierarchy roles.
  const clusters: ColorCluster[] = [];
  const sortedObs = [...observations].sort((a, b) => b.weight - a.weight);

  for (const obs of sortedObs) {
    let matched: ColorCluster | null = null;
    let bestDist = Infinity;
    const isNeutral = obs.oklch.c < 0.03;
    const effectiveThreshold = isNeutral ? Math.min(deltaEThreshold, 1.25) : deltaEThreshold;

    for (const c of clusters) {
      const dist = oklchDistance(obs.oklch, c.representative.oklch);
      if (dist <= effectiveThreshold && dist < bestDist) {
        bestDist = dist;
        matched = c;
      }
    }
    if (matched) {
      matched.totalWeight += obs.weight;
      matched.usageCount += 1;
      matched.contexts.add(obs.context);
      matched.contextWeights[obs.context] += obs.weight;
    } else {
      clusters.push({
        representative: obs,
        totalWeight: obs.weight,
        usageCount: 1,
        contexts: new Set([obs.context]),
        contextWeights: {
          background: obs.context === 'background' ? obs.weight : 0,
          text: obs.context === 'text' ? obs.weight : 0,
          border: obs.context === 'border' ? obs.weight : 0,
          interactive: obs.context === 'interactive' ? obs.weight : 0,
        },
      });
    }
  }

  const byRole: Partial<Record<PaletteRoleName, ColorToken>> = {};
  const assignedClusters = new Set<ColorCluster>();

  const assign = (role: PaletteRoleName, cluster: ColorCluster): ColorToken => {
    assignedClusters.add(cluster);
    const token: ColorToken = {
      id: `color-${role.replace(/\./g, '-')}`,
      role,
      hex: cluster.representative.hex,
      rgba: cluster.representative.rgba,
      oklch: cluster.representative.oklch,
      cssVar: `--color-${role.replace(/\./g, '-')}`,
      usageCount: cluster.usageCount,
      pixelWeight: Math.round(cluster.totalWeight),
      contexts: Array.from(cluster.contexts),
    };
    byRole[role] = token;
    return token;
  };

  // 1. surface.canvas: largest background-weighted cluster (excluding pure transparent)
  const bgClusters = clusters
    .filter((c) => c.contextWeights.background > 0)
    .sort((a, b) => b.contextWeights.background - a.contextWeights.background);

  if (bgClusters.length > 0) {
    assign('surface.canvas', bgClusters[0]);
  }
  const canvasLum = byRole['surface.canvas'] ? relativeLuminance(byRole['surface.canvas'].rgba) : 1;
  const themePolarity: PaletteRoles['themePolarity'] = canvasLum < 0.25 ? 'dark' : 'light';

  // 2. surface.elevated & surface.muted from remaining background clusters
  const secondaryBgs = bgClusters.filter((c) => !assignedClusters.has(c) && c.representative.oklch.c < 0.08);
  if (secondaryBgs.length > 0) {
    // Elevated is lighter in light mode or slightly brighter in dark mode
    const sorted = [...secondaryBgs].sort((a, b) =>
      themePolarity === 'light'
        ? b.representative.oklch.l - a.representative.oklch.l
        : b.representative.oklch.l - a.representative.oklch.l,
    );
    assign('surface.elevated', sorted[0]);
    if (sorted.length > 1) {
      assign('surface.muted', sorted[1]);
    }
  }

  // 3. brand.primary & brand.secondary & accent: chromatic clusters weighted by interactive/bg/text prominence
  const chromaticClusters = clusters
    .filter((c) => !assignedClusters.has(c) && c.representative.oklch.c >= 0.055)
    .sort((a, b) => {
      const scoreA = a.contextWeights.interactive * 3 + a.totalWeight * (1 + a.representative.oklch.c * 4);
      const scoreB = b.contextWeights.interactive * 3 + b.totalWeight * (1 + b.representative.oklch.c * 4);
      return scoreB - scoreA;
    });

  if (chromaticClusters.length > 0) {
    assign('brand.primary', chromaticClusters[0]);
  }
  if (chromaticClusters.length > 1) {
    // Pick next distinct hue/color
    const primary = chromaticClusters[0];
    const second = chromaticClusters.find((c) => oklchDistance(c.representative.oklch, primary.representative.oklch) >= 12);
    if (second) assign('brand.secondary', second);
  }
  if (chromaticClusters.length > 2) {
    const accentCand = chromaticClusters.find((c) => !assignedClusters.has(c));
    if (accentCand) assign('accent', accentCand);
  }

  // 4. Text hierarchy
  const textClusters = clusters
    .filter((c) => c.contextWeights.text > 0)
    .sort((a, b) => b.contextWeights.text - a.contextWeights.text);

  const canvasRgba = byRole['surface.canvas']?.rgba ?? { r: 255, g: 255, b: 255, a: 1 };

  // primary text: highest-contrast neutral ink among clusters passing WCAG AA (>= 4.5)
  const aaTextClusters = textClusters.filter(
    (c) => !assignedClusters.has(c) && wcagContrastRatio(c.representative.rgba, canvasRgba) >= 4.5,
  );
  const primaryTextCand =
    [...aaTextClusters].sort((a, b) => {
      const neutralBonusA = a.representative.oklch.c < 0.06 ? 1 : 0;
      const neutralBonusB = b.representative.oklch.c < 0.06 ? 1 : 0;
      if (neutralBonusA !== neutralBonusB) return neutralBonusB - neutralBonusA;
      const crA = wcagContrastRatio(a.representative.rgba, canvasRgba);
      const crB = wcagContrastRatio(b.representative.rgba, canvasRgba);
      return crB - crA || b.contextWeights.text - a.contextWeights.text;
    })[0] ?? textClusters.find((c) => !assignedClusters.has(c));
  if (primaryTextCand && !assignedClusters.has(primaryTextCand)) {
    assign('text.primary', primaryTextCand);
  }

  const remainingText = textClusters.filter(
    (c) => !assignedClusters.has(c) && wcagContrastRatio(c.representative.rgba, canvasRgba) >= 2.2,
  );
  if (remainingText.length > 0) {
    assign('text.secondary', remainingText[0]);
  }
  if (remainingText.length > 1) {
    assign('text.muted', remainingText[1]);
  }

  // inverse text (e.g., white text on brand buttons)
  const inverseCand = textClusters.find(
    (c) => !assignedClusters.has(c) && wcagContrastRatio(c.representative.rgba, canvasRgba) < 2.2,
  );
  if (inverseCand) {
    assign('text.inverse', inverseCand);
  }

  // 5. Borders
  const borderClusters = clusters
    .filter((c) => !assignedClusters.has(c) && c.contextWeights.border > 0)
    .sort((a, b) => b.contextWeights.border - a.contextWeights.border);
  if (borderClusters.length > 0) {
    assign('border.subtle', borderClusters[0]);
  }
  if (borderClusters.length > 1) {
    assign('border.strong', borderClusters[1]);
  }

  // Collect assigned + top remaining tokens up to 16 total
  const tokens: ColorToken[] = Object.values(byRole).filter((t): t is ColorToken => Boolean(t));
  let extraIdx = 1;
  for (const c of clusters) {
    if (assignedClusters.has(c)) continue;
    if (tokens.length >= 16) break;
    const role = `palette.extra-${extraIdx++}`;
    tokens.push({
      id: `color-extra-${extraIdx - 1}`,
      role,
      hex: c.representative.hex,
      rgba: c.representative.rgba,
      oklch: c.representative.oklch,
      cssVar: `--color-extra-${extraIdx - 1}`,
      usageCount: c.usageCount,
      pixelWeight: Math.round(c.totalWeight),
      contexts: Array.from(c.contexts),
    });
  }

  // Build contrast pairs
  const contrastPairs: ContrastPair[] = [];
  const bgRoles: PaletteRoleName[] = ['surface.canvas', 'surface.elevated', 'brand.primary'];
  const fgRoles: PaletteRoleName[] = ['text.primary', 'text.secondary', 'text.inverse'];

  for (const bgRole of bgRoles) {
    const bgTok = byRole[bgRole];
    if (!bgTok) continue;
    for (const fgRole of fgRoles) {
      const fgTok = byRole[fgRole];
      if (!fgTok || fgTok.id === bgTok.id) continue;
      const ratio = wcagContrastRatio(fgTok.rgba, bgTok.rgba);
      if (ratio >= 2.5 || (bgRole === 'surface.canvas' && fgRole === 'text.primary')) {
        contrastPairs.push({
          foregroundRole: fgRole,
          backgroundRole: bgRole,
          foregroundHex: fgTok.hex,
          backgroundHex: bgTok.hex,
          ratio,
          aaNormal: ratio >= 4.5,
          aaLarge: ratio >= 3.0,
          aaaNormal: ratio >= 7.0,
        });
      }
    }
  }

  return {
    tokens,
    byRole,
    contrastPairs,
    themePolarity,
  };
}
