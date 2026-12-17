import type { CapturedAnimation, ComputedNode } from '../../types/ir.js';
import type {
  MotionToken,
  MotionVocabulary,
  RadiusToken,
  RadiusVocabulary,
  ShadowToken,
  ShadowVocabulary,
  SpacingSystem,
  SpacingToken,
} from '../../types/tokens.js';
import { parsePx } from '../normalize/style-normalizer.js';

function collectLayoutMetrics(
  node: ComputedNode,
  spacingCounts: Map<number, number>,
  containerWidths: Set<number>,
  sectionRhythms: Map<number, number>,
  radiusCounts: Map<string, { px: number; count: number }>,
  shadowCounts: Map<string, number>,
  transitionCounts: Map<string, { durationMs: number; easing: string; properties: string[]; count: number }>,
): void {
  if (!node.isVisible) return;

  const ns = node.normalizedStyles;
  const paddings = ns?.paddingPx ?? [
    parsePx(node.styles.paddingTop, 0),
    parsePx(node.styles.paddingRight, 0),
    parsePx(node.styles.paddingBottom, 0),
    parsePx(node.styles.paddingLeft, 0),
  ];
  const margins = ns?.marginPx ?? [
    parsePx(node.styles.marginTop, 0),
    parsePx(node.styles.marginRight, 0),
    parsePx(node.styles.marginBottom, 0),
    parsePx(node.styles.marginLeft, 0),
  ];
  const rowGap = ns?.rowGapPx ?? parsePx(node.styles.rowGap, 0);
  const colGap = ns?.columnGapPx ?? parsePx(node.styles.columnGap, 0);

  for (const val of [...paddings, ...margins, rowGap, colGap]) {
    const rounded = Math.round(val);
    if (rounded >= 2 && rounded <= 160) {
      spacingCounts.set(rounded, (spacingCounts.get(rounded) || 0) + 1);
    }
  }

  // Track vertical sibling gaps for rhythm
  if (node.children.length >= 2) {
    for (let i = 1; i < node.children.length; i++) {
      const prev = node.children[i - 1];
      const curr = node.children[i];
      const dy = Math.round(curr.rect.y - (prev.rect.y + prev.rect.height));
      if (dy >= 4 && dy <= 160) {
        spacingCounts.set(dy, (spacingCounts.get(dy) || 0) + 1);
        if (dy >= 24) {
          sectionRhythms.set(dy, (sectionRhythms.get(dy) || 0) + 1);
        }
      }
    }
  }

  // Container max-widths
  const maxW = parsePx(node.styles.maxWidth, 0);
  if (maxW >= 600 && maxW <= 1600) {
    containerWidths.add(Math.round(maxW));
  }

  // Radii
  const radii = ns?.borderRadiusPx ?? [parsePx(node.styles.borderTopLeftRadius, 0)];
  const r0 = Math.round(radii[0]);
  if (r0 > 0) {
    const cssVal = r0 >= 999 ? '9999px' : `${r0}px`;
    const prev = radiusCounts.get(cssVal);
    radiusCounts.set(cssVal, { px: r0, count: (prev?.count || 0) + 1 });
  }

  // Shadows
  const shadow = node.styles.boxShadow?.trim();
  if (shadow && shadow !== 'none') {
    shadowCounts.set(shadow, (shadowCounts.get(shadow) || 0) + 1);
  }

  // CSS transitions
  const durRaw = node.styles.transitionDuration?.trim();
  if (durRaw && durRaw !== '0s' && durRaw !== '0ms') {
    const durMs = durRaw.endsWith('ms') ? parseFloat(durRaw) : parseFloat(durRaw) * 1000;
    if (Number.isFinite(durMs) && durMs > 0) {
      const easing = node.styles.transitionTimingFunction || 'ease';
      const props = (node.styles.transitionProperty || 'all')
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const key = `${Math.round(durMs)}|${easing}|${props.join(',')}`;
      const existing = transitionCounts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        transitionCounts.set(key, { durationMs: Math.round(durMs), easing, properties: props, count: 1 });
      }
    }
  }

  for (const child of node.children) {
    collectLayoutMetrics(
      child,
      spacingCounts,
      containerWidths,
      sectionRhythms,
      radiusCounts,
      shadowCounts,
      transitionCounts,
    );
  }
}

export function extractSpacingAndSurfaceVocab(
  roots: ComputedNode[],
  animations: CapturedAnimation[] = [],
): {
  spacing: SpacingSystem;
  radii: RadiusVocabulary;
  shadows: ShadowVocabulary;
  motion: MotionVocabulary;
} {
  const spacingCounts = new Map<number, number>();
  const containerWidths = new Set<number>();
  const sectionRhythms = new Map<number, number>();
  const radiusCounts = new Map<string, { px: number; count: number }>();
  const shadowCounts = new Map<string, number>();
  const transitionCounts = new Map<
    string,
    { durationMs: number; easing: string; properties: string[]; count: number }
  >();

  for (const root of roots) {
    collectLayoutMetrics(
      root,
      spacingCounts,
      containerWidths,
      sectionRhythms,
      radiusCounts,
      shadowCounts,
      transitionCounts,
    );
  }

  // Detect base quantum: compare 4px, 8px, 6px
  let totalWeight = 0;
  for (const count of spacingCounts.values()) totalWeight += count;

  let bestQuantum = 4;
  let bestScore = 0;
  for (const q of [8, 4, 6]) {
    let hitWeight = 0;
    for (const [val, count] of spacingCounts.entries()) {
      const rem = val % q;
      if (rem === 0 || q - rem === 0) {
        hitWeight += count;
      }
    }
    const score = totalWeight > 0 ? hitWeight / totalWeight : 1;
    // Prefer 8px when 8px fits >= 75% of observations
    if (q === 8 && score >= 0.75) {
      bestQuantum = 8;
      bestScore = score;
      break;
    }
    if (score > bestScore) {
      bestScore = score;
      bestQuantum = q;
    }
  }

  const scale: SpacingToken[] = Array.from(spacingCounts.entries())
    .sort((a, b) => a[0] - b[0])
    .filter(([, count]) => count >= 1)
    .slice(0, 14)
    .map(([px, count]) => {
      const step = Math.round((px / bestQuantum) * 100) / 100;
      const slug = String(step).replace('.', '_');
      return {
        id: `space-${slug}`,
        step,
        px,
        rem: Math.round((px / 16) * 1000) / 1000,
        usageCount: count,
        cssVar: `--space-${slug}`,
      };
    });

  // Radius vocabulary
  const radiusEntries = Array.from(radiusCounts.entries()).sort((a, b) => a[1].px - b[1].px);
  const radiusNames = ['sm', 'md', 'lg', 'xl'];
  const radiusTokens: RadiusToken[] = radiusEntries.map(([cssVal, info], idx) => {
    const name = info.px >= 999 ? 'pill' : radiusNames[idx] ?? `r-${info.px}`;
    return {
      id: `radius-${name}`,
      name,
      px: info.px,
      cssValue: cssVal,
      usageCount: info.count,
      cssVar: `--radius-${name}`,
    };
  });

  // Shadow vocabulary sorted by perceived elevation (blur + y offset)
  const parseShadowElevation = (css: string): number => {
    const nums = css.match(/-?\d+(\.\d+)?px/g)?.map((n) => Math.abs(parseFloat(n))) ?? [4];
    return Math.round(nums.reduce((a, b) => a + b, 0) * 10) / 10;
  };
  const shadowNames = ['sm', 'md', 'lg', 'xl'];
  const shadowEntries = Array.from(shadowCounts.entries())
    .map(([cssValue, usageCount]) => ({
      cssValue,
      usageCount,
      elevationScore: parseShadowElevation(cssValue),
    }))
    .sort((a, b) => a.elevationScore - b.elevationScore);

  const shadowTokens: ShadowToken[] = shadowEntries.slice(0, 6).map((s, idx) => {
    const name = shadowNames[idx] ?? `elev-${idx + 1}`;
    return {
      id: `shadow-${name}`,
      name,
      cssValue: s.cssValue,
      elevationScore: s.elevationScore,
      usageCount: s.usageCount,
      cssVar: `--shadow-${name}`,
    };
  });

  // Motion vocabulary (transitions + captured WAAPI animations)
  const motionTokens: MotionToken[] = [];
  let tIdx = 1;
  for (const t of Array.from(transitionCounts.values()).sort((a, b) => b.count - a.count).slice(0, 6)) {
    motionTokens.push({
      id: `motion-transition-${tIdx}`,
      name: `transition-${tIdx++}`,
      durationMs: t.durationMs,
      easing: t.easing,
      properties: t.properties,
      kind: 'transition',
      usageCount: t.count,
    });
  }

  let kIdx = 1;
  const seenAnimNames = new Set<string>();
  for (const anim of animations) {
    const key = anim.animationName || anim.id;
    if (seenAnimNames.has(key)) continue;
    seenAnimNames.add(key);
    motionTokens.push({
      id: `motion-keyframe-${kIdx}`,
      name: anim.animationName || `keyframe-${kIdx}`,
      durationMs: anim.durationMs,
      easing: anim.easing,
      properties: Array.from(
        new Set(
          anim.keyframes.flatMap((kf) =>
            Object.keys(kf).filter((k) => k !== 'offset' && k !== 'easing'),
          ),
        ),
      ),
      kind: 'keyframe',
      keyframes: anim.keyframes,
      usageCount: 1,
    });
    kIdx++;
  }

  return {
    spacing: {
      baseQuantumPx: bestQuantum,
      gridFitScore: Math.round(bestScore * 1000) / 1000,
      scale,
      containerMaxWidthsPx: Array.from(containerWidths).sort((a, b) => a - b),
      sectionVerticalRhythmPx: Array.from(sectionRhythms.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([px]) => px),
    },
    radii: { tokens: radiusTokens },
    shadows: { tokens: shadowTokens },
    motion: { tokens: motionTokens },
  };
}
