import type { DesignTokenSystem, MultiPageConsistencyReport } from '../../types/tokens.js';
import { oklchDistance } from './color-tokens.js';

export interface PageTokenSummary {
  pathname: string;
  url: string;
  tokens: DesignTokenSystem;
}

/**
 * Validates token consistency across multiple crawled pages of a site.
 * Computes per-category overlap (palette, typography, spacing, radii) against the
 * site-wide token system and emits validated tokens vs page-specific overrides.
 */
export function evaluateMultiPageConsistency(
  siteTokens: DesignTokenSystem,
  pageSummaries: PageTokenSummary[],
): MultiPageConsistencyReport {
  if (pageSummaries.length <= 1) {
    return {
      pageCount: pageSummaries.length,
      pageUrls: pageSummaries.map((p) => p.url),
      paletteConsistency: 1,
      typographyConsistency: 1,
      spacingConsistency: 1,
      radiiConsistency: 1,
      overallConsistency: 1,
      validatedTokenIds: [
        ...siteTokens.palette.tokens.map((t) => t.id),
        ...siteTokens.typography.styles.map((t) => t.id),
        ...siteTokens.spacing.scale.map((t) => t.id),
      ],
      pageSpecificOverrides: [],
    };
  }

  const overrides: MultiPageConsistencyReport['pageSpecificOverrides'] = [];
  const paletteScores: number[] = [];
  const typoScores: number[] = [];
  const spacingScores: number[] = [];
  const radiiScores: number[] = [];
  const validated = new Set<string>();

  for (const page of pageSummaries) {
    // Palette: fraction of page palette tokens matching a site token within deltaE <= 8
    const pageColors = page.tokens.palette.tokens;
    let colorHits = 0;
    for (const pc of pageColors) {
      const match = siteTokens.palette.tokens.find((sc) => oklchDistance(pc.oklch, sc.oklch) <= 8);
      if (match) {
        colorHits++;
        validated.add(match.id);
      } else {
        overrides.push({
          pathname: page.pathname,
          category: 'palette',
          detail: `Extra color ${pc.hex} (${pc.role}) not in primary site palette`,
        });
      }
    }
    paletteScores.push(pageColors.length > 0 ? colorHits / pageColors.length : 1);

    // Typography: font family & size scale overlap
    const pageStyles = page.tokens.typography.styles;
    let typoHits = 0;
    for (const ps of pageStyles) {
      const match = siteTokens.typography.styles.find(
        (ss) => Math.abs(ss.fontSizePx - ps.fontSizePx) <= 1.5,
      );
      if (match) {
        typoHits++;
        validated.add(match.id);
      } else {
        overrides.push({
          pathname: page.pathname,
          category: 'typography',
          detail: `Custom type size ${ps.fontSizePx}px (${ps.role})`,
        });
      }
    }
    typoScores.push(pageStyles.length > 0 ? typoHits / pageStyles.length : 1);

    // Spacing: quantum & step overlap
    const pageSpace = page.tokens.spacing.scale;
    let spaceHits = 0;
    for (const sp of pageSpace) {
      const match = siteTokens.spacing.scale.find((ss) => Math.abs(ss.px - sp.px) <= 2);
      if (match) {
        spaceHits++;
        validated.add(match.id);
      }
    }
    const quantumBonus = page.tokens.spacing.baseQuantumPx === siteTokens.spacing.baseQuantumPx ? 1 : 0.7;
    spacingScores.push(
      (pageSpace.length > 0 ? spaceHits / pageSpace.length : 1) * 0.7 + quantumBonus * 0.3,
    );

    // Radii
    const pageRadii = page.tokens.radii.tokens;
    let radiiHits = 0;
    for (const pr of pageRadii) {
      const match = siteTokens.radii.tokens.find((sr) => Math.abs(sr.px - pr.px) <= 2);
      if (match) {
        radiiHits++;
        validated.add(match.id);
      }
    }
    radiiScores.push(pageRadii.length > 0 ? radiiHits / pageRadii.length : 1);
  }

  const avg = (arr: number[]) =>
    arr.length > 0 ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 1000) / 1000 : 1;

  const paletteConsistency = avg(paletteScores);
  const typographyConsistency = avg(typoScores);
  const spacingConsistency = avg(spacingScores);
  const radiiConsistency = avg(radiiScores);
  const overallConsistency =
    Math.round(
      (paletteConsistency * 0.35 +
        typographyConsistency * 0.3 +
        spacingConsistency * 0.25 +
        radiiConsistency * 0.1) *
        1000,
    ) / 1000;

  return {
    pageCount: pageSummaries.length,
    pageUrls: pageSummaries.map((p) => p.url),
    paletteConsistency,
    typographyConsistency,
    spacingConsistency,
    radiiConsistency,
    overallConsistency,
    validatedTokenIds: Array.from(validated),
    pageSpecificOverrides: overrides,
  };
}
