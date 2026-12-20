import type { ComputedNode } from '../../types/ir.js';
import type { TypeScale, TypeStyle, TypographyRoleName } from '../../types/tokens.js';
import { parseFontWeight, parsePx } from '../normalize/style-normalizer.js';
import {
  classifyGenericStack,
  isGenericFontFamily,
  resolvePrimaryFontFamily,
} from './font-family.js';

export { classifyGenericStack, resolvePrimaryFontFamily } from './font-family.js';

function pickDominantFamily(weights: Map<string, number>, fallback?: string): string | undefined {
  let best: string | undefined = fallback;
  let bestWeight = fallback ? weights.get(fallback) ?? -1 : -1;
  for (const [family, weight] of weights) {
    if (weight > bestWeight) {
      best = family;
      bestWeight = weight;
    }
  }
  return best;
}

interface TypeObservation {
  fontFamily: string;
  fontSizePx: number;
  lineHeightPx: number;
  fontWeight: number;
  letterSpacingPx: number;
  textTransform: string;
  charWeight: number;
  isHeadingTag: boolean;
  isMono: boolean;
  isCodeOrLabel: boolean;
}

const MODULAR_RATIOS: Array<{ name: string; ratio: number }> = [
  { name: 'Minor Second', ratio: 1.067 },
  { name: 'Major Second', ratio: 1.125 },
  { name: 'Minor Third', ratio: 1.2 },
  { name: 'Major Third', ratio: 1.25 },
  { name: 'Perfect Fourth', ratio: 1.333 },
  { name: 'Augmented Fourth', ratio: 1.414 },
  { name: 'Perfect Fifth', ratio: 1.5 },
  { name: 'Golden Ratio', ratio: 1.618 },
];

function collectTypeObservations(node: ComputedNode, out: TypeObservation[]): void {
  if (!node.isVisible) return;

  if (node.directText.length > 0) {
    const ns = node.normalizedStyles;
    const fontSizePx = ns?.fontSizePx ?? parsePx(node.styles.fontSize, 16);
    const lineHeightPx = ns?.lineHeightPx ?? Math.round(fontSizePx * 1.45 * 100) / 100;
    const fontWeight = ns?.fontWeightNum ?? parseFontWeight(node.styles.fontWeight);
    const letterSpacingPx = ns?.letterSpacingPx ?? parsePx(node.styles.letterSpacing, 0);
    const fam = resolvePrimaryFontFamily(node.styles.fontFamily);
    const stackInfo = classifyGenericStack(node.styles.fontFamily);

    out.push({
      fontFamily: fam,
      fontSizePx,
      lineHeightPx,
      fontWeight,
      letterSpacingPx,
      textTransform: node.styles.textTransform || 'none',
      charWeight: Math.max(1, node.directText.length),
      isHeadingTag: /^h[1-6]$/.test(node.tag),
      isMono: stackInfo.key === 'mono' || node.tag === 'code' || node.tag === 'pre',
      isCodeOrLabel:
        node.tag === 'label' ||
        node.tag === 'button' ||
        node.semanticHints.includes('badge') ||
        node.semanticHints.includes('label'),
    });
  }

  for (const child of node.children) {
    collectTypeObservations(child, out);
  }
}

export function extractTypeScale(roots: ComputedNode[]): TypeScale {
  const obs: TypeObservation[] = [];
  for (const root of roots) {
    collectTypeObservations(root, obs);
  }

  const detectedOriginals = new Set<string>();
  let sansStack = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  let serifStack: string | undefined;
  let monoStack: string | undefined;
  const resolvedWeights: Record<'sans' | 'serif' | 'mono', Map<string, number>> = {
    sans: new Map(),
    serif: new Map(),
    mono: new Map(),
  };

  // Cluster by (rounded fontSizePx, rounded fontWeight bucket, isMono)
  interface ClusterAcc {
    fontFamily: string;
    familyWeights: Map<string, number>;
    genericStack: string;
    isMono: boolean;
    fontSizePx: number;
    lineHeightWeightedSum: number;
    fontWeight: number;
    letterSpacingPx: number;
    textTransform: string;
    usageCount: number;
    charWeight: number;
    headingVotes: number;
    labelVotes: number;
  }

  const map = new Map<string, ClusterAcc>();

  for (const o of obs) {
    if (!isGenericFontFamily(o.fontFamily)) {
      detectedOriginals.add(o.fontFamily);
    }
    const stackInfo = classifyGenericStack(o.fontFamily);
    if (stackInfo.key === 'sans') sansStack = stackInfo.stack;
    if (stackInfo.key === 'serif') serifStack = stackInfo.stack;
    if (stackInfo.key === 'mono') monoStack = stackInfo.stack;
    if (!isGenericFontFamily(o.fontFamily)) {
      const bucket = resolvedWeights[stackInfo.key];
      bucket.set(o.fontFamily, (bucket.get(o.fontFamily) || 0) + o.charWeight);
    }

    const sizeBucket = Math.round(o.fontSizePx * 2) / 2;
    const weightBucket = Math.round(o.fontWeight / 100) * 100;
    const key = `${sizeBucket}|${weightBucket}|${o.isMono ? 'm' : 'n'}`;

    const existing = map.get(key);
    if (existing) {
      existing.usageCount += 1;
      existing.charWeight += o.charWeight;
      existing.lineHeightWeightedSum += o.lineHeightPx * o.charWeight;
      existing.familyWeights.set(o.fontFamily, (existing.familyWeights.get(o.fontFamily) || 0) + o.charWeight);
      existing.fontFamily = pickDominantFamily(existing.familyWeights, existing.fontFamily) ?? existing.fontFamily;
      if (o.isHeadingTag) existing.headingVotes += 1;
      if (o.isCodeOrLabel) existing.labelVotes += 1;
    } else {
      map.set(key, {
        fontFamily: o.fontFamily,
        familyWeights: new Map([[o.fontFamily, o.charWeight]]),
        genericStack: stackInfo.stack,
        isMono: o.isMono,
        fontSizePx: sizeBucket,
        lineHeightWeightedSum: o.lineHeightPx * o.charWeight,
        fontWeight: weightBucket,
        letterSpacingPx: Math.round(o.letterSpacingPx * 100) / 100,
        textTransform: o.textTransform,
        usageCount: 1,
        charWeight: o.charWeight,
        headingVotes: o.isHeadingTag ? 1 : 0,
        labelVotes: o.isCodeOrLabel ? 1 : 0,
      });
    }
  }

  const clusters = Array.from(map.values()).sort((a, b) => b.fontSizePx - a.fontSizePx);

  // Detect body base size: most char-weighted non-mono cluster in 13px..19px, fallback to highest charWeight
  const bodyCandidate =
    [...clusters]
      .filter((c) => !c.isMono && c.fontSizePx >= 13 && c.fontSizePx <= 19)
      .sort((a, b) => b.charWeight - a.charWeight)[0] ??
    [...clusters].sort((a, b) => b.charWeight - a.charWeight)[0];

  const baseSizePx = bodyCandidate ? bodyCandidate.fontSizePx : 16;

  // Fit modular scale ratio using consecutive step ratios (avoids fine-grid overfitting by 1.067)
  const nonMonoSizes = Array.from(
    new Set(clusters.filter((c) => !c.isMono).map((c) => c.fontSizePx)),
  ).sort((a, b) => a - b);
  const uniqueSizes = nonMonoSizes.length >= 2 ? nonMonoSizes : Array.from(new Set(clusters.map((c) => c.fontSizePx))).sort((a, b) => a - b);

  let bestRatio = MODULAR_RATIOS[3]; // Major Third default
  let bestError = Infinity;

  if (uniqueSizes.length >= 2) {
    const stepRatios: number[] = [];
    for (let i = 1; i < uniqueSizes.length; i++) {
      stepRatios.push(uniqueSizes[i] / uniqueSizes[i - 1]);
    }

    for (const candidate of MODULAR_RATIOS) {
      let errSum = 0;
      for (const r of stepRatios) {
        // Adjacent observed scale levels should be 1 or at most 2 steps apart
        const k = Math.min(2, Math.max(1, Math.round(Math.log(r) / Math.log(candidate.ratio))));
        const predictedRatio = Math.pow(candidate.ratio, k);
        errSum += Math.abs(r - predictedRatio) / r;
      }
      // Also check distance from baseSizePx powers
      let powerErr = 0;
      for (const sz of uniqueSizes) {
        const exp = Math.round(Math.log(sz / baseSizePx) / Math.log(candidate.ratio));
        const predicted = baseSizePx * Math.pow(candidate.ratio, exp);
        powerErr += Math.abs(sz - predicted) / sz;
      }
      const meanErr = (errSum / stepRatios.length) * 0.75 + (powerErr / uniqueSizes.length) * 0.25;
      if (meanErr < bestError) {
        bestError = meanErr;
        bestRatio = candidate;
      }
    }
  } else {
    bestError = 0;
  }

  // Assign semantic typography roles
  const byRole: Partial<Record<TypographyRoleName, TypeStyle>> = {};
  const styles: TypeStyle[] = [];
  const assigned = new Set<ClusterAcc>();

  const bindRole = (role: TypographyRoleName, c: ClusterAcc): void => {
    assigned.add(c);
    const avgLh = Math.round((c.lineHeightWeightedSum / c.charWeight) * 100) / 100;
    const style: TypeStyle = {
      id: `type-${role}`,
      role,
      fontFamily: c.fontFamily,
      genericStack: c.genericStack,
      fontSizePx: c.fontSizePx,
      lineHeightPx: avgLh,
      lineHeightRatio: Math.round((avgLh / Math.max(1, c.fontSizePx)) * 100) / 100,
      fontWeight: c.fontWeight,
      letterSpacingPx: c.letterSpacingPx,
      textTransform: c.textTransform,
      usageCount: c.usageCount,
      charWeight: c.charWeight,
      cssVarPrefix: `--type-${role}`,
    };
    byRole[role] = style;
    styles.push(style);
  };

  if (bodyCandidate) {
    bindRole('body', bodyCandidate);
  }

  const monoCand = clusters.find((c) => c.isMono && !assigned.has(c));
  if (monoCand) {
    bindRole('mono', monoCand);
  }

  const larger = clusters.filter((c) => !assigned.has(c) && !c.isMono && c.fontSizePx > baseSizePx);
  const headingRoles: TypographyRoleName[] = ['display', 'h1', 'h2', 'h3', 'h4', 'body-lg'];
  if (larger.length > 0) {
    // If largest size is >= 2.2 * baseSize, treat as display; otherwise start from h1
    const startIdx = larger[0].fontSizePx >= baseSizePx * 2.2 ? 0 : 1;
    let roleIdx = startIdx;
    for (const c of larger) {
      if (roleIdx < headingRoles.length) {
        bindRole(headingRoles[roleIdx++], c);
      }
    }
  }

  const smaller = clusters
    .filter((c) => !assigned.has(c) && !c.isMono && c.fontSizePx < baseSizePx)
    .sort((a, b) => b.fontSizePx - a.fontSizePx);
  const smallRoles: TypographyRoleName[] = ['body-sm', 'label', 'caption'];
  let sIdx = 0;
  for (const c of smaller) {
    if (sIdx < smallRoles.length) {
      if (c.labelVotes > 0 && !byRole['label']) {
        bindRole('label', c);
      } else {
        while (sIdx < smallRoles.length && byRole[smallRoles[sIdx]]) sIdx++;
        if (sIdx < smallRoles.length) {
          bindRole(smallRoles[sIdx++], c);
        }
      }
    }
  }

  // Include any leftover clusters as numbered steps
  let extraStep = 1;
  for (const c of clusters) {
    if (assigned.has(c)) continue;
    const role = `scale-${extraStep++}`;
    const avgLh = Math.round((c.lineHeightWeightedSum / c.charWeight) * 100) / 100;
    styles.push({
      id: `type-${role}`,
      role,
      fontFamily: c.fontFamily,
      genericStack: c.genericStack,
      fontSizePx: c.fontSizePx,
      lineHeightPx: avgLh,
      lineHeightRatio: Math.round((avgLh / Math.max(1, c.fontSizePx)) * 100) / 100,
      fontWeight: c.fontWeight,
      letterSpacingPx: c.letterSpacingPx,
      textTransform: c.textTransform,
      usageCount: c.usageCount,
      charWeight: c.charWeight,
      cssVarPrefix: `--type-${role}`,
    });
  }

  styles.sort((a, b) => b.fontSizePx - a.fontSizePx);

  return {
    baseSizePx,
    modularRatio: bestRatio.ratio,
    modularRatioName: bestRatio.name,
    fitError: Math.round(bestError * 1000) / 1000,
    fontFamilies: {
      sans: sansStack,
      serif: serifStack,
      mono: monoStack,
      detectedOriginals: Array.from(detectedOriginals),
      resolved: {
        sans: pickDominantFamily(resolvedWeights.sans),
        serif: pickDominantFamily(resolvedWeights.serif),
        mono: pickDominantFamily(resolvedWeights.mono),
      },
    },
    styles,
    byRole,
  };
}
