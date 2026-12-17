import type { NormalizedCapture, NormalizedSiteCapture } from '../../types/ir.js';
import type { DistilledPage, DistilledSite } from '../../types/distill.js';
import type { DesignTokenSystem } from '../../types/tokens.js';
import { extractColorTokens } from './color-tokens.js';
import { detectComponents } from './isomorphism.js';
import { evaluateMultiPageConsistency, type PageTokenSummary } from './multi-page.js';
import { segmentPageMultimodal } from './segmenter.js';
import { extractSpacingAndSurfaceVocab } from './spacing-tokens.js';
import { extractTypeScale } from './type-scale.js';

function pickPrimaryBreakpoint(capture: NormalizedCapture): string {
  if (capture.breakpoints.desktop) return 'desktop';
  const keys = Object.keys(capture.breakpoints);
  return keys[0] ?? 'desktop';
}

export function distillCapture(capture: NormalizedCapture): DistilledPage {
  const primaryBpKey = pickPrimaryBreakpoint(capture);
  const allBps = Object.values(capture.breakpoints);
  const roots = allBps.map((b) => b.root);
  const primaryBp = capture.breakpoints[primaryBpKey];

  const palette = extractColorTokens(roots);
  const typography = extractTypeScale(roots);
  const allAnimations = allBps.flatMap((b) => b.animations);
  const { spacing, radii, shadows, motion } = extractSpacingAndSurfaceVocab(roots, allAnimations);

  const breakpointsMap: Record<string, number> = {};
  for (const [k, v] of Object.entries(capture.breakpoints)) {
    breakpointsMap[k] = v.breakpoint.width;
  }

  const tokens: DesignTokenSystem = {
    version: '1.0.0',
    sourceUrl: capture.url,
    extractedAt: new Date().toISOString(),
    breakpoints: breakpointsMap,
    palette,
    typography,
    spacing,
    radii,
    shadows,
    motion,
  };

  const inventory = detectComponents(primaryBp.root, primaryBp.stateDeltas);
  const allInstances = inventory.components.flatMap((c) => c.instances);

  const blueprint = segmentPageMultimodal(
    capture.url,
    capture.pathname,
    primaryBp.root,
    primaryBp.fullPageScreenshotBase64,
    primaryBp.breakpoint.width,
    primaryBp.scrollHeight,
    allInstances,
  );

  return {
    url: capture.url,
    pathname: capture.pathname,
    title: capture.title,
    tokens,
    blueprint,
    inventory,
  };
}

export function distillSite(site: NormalizedSiteCapture): DistilledSite {
  const distilledPages = site.pages.map((p) => distillCapture(p));
  const primaryPage = distilledPages[0];

  // Pool all page roots for site-wide design token extraction
  const allRoots = site.pages.flatMap((p) => Object.values(p.breakpoints).map((b) => b.root));
  const allAnimations = site.pages.flatMap((p) =>
    Object.values(p.breakpoints).flatMap((b) => b.animations),
  );

  const palette = extractColorTokens(allRoots);
  const typography = extractTypeScale(allRoots);
  const { spacing, radii, shadows, motion } = extractSpacingAndSurfaceVocab(allRoots, allAnimations);

  const siteTokens: DesignTokenSystem = {
    version: '1.0.0',
    sourceUrl: site.entryUrl,
    extractedAt: new Date().toISOString(),
    breakpoints: primaryPage?.tokens.breakpoints ?? { desktop: 1440, tablet: 768, mobile: 390 },
    palette,
    typography,
    spacing,
    radii,
    shadows,
    motion,
  };

  const summaries: PageTokenSummary[] = distilledPages.map((dp) => ({
    pathname: dp.pathname,
    url: dp.url,
    tokens: dp.tokens,
  }));

  siteTokens.multiPage = evaluateMultiPageConsistency(siteTokens, summaries);

  return {
    entryUrl: site.entryUrl,
    distilledAt: new Date().toISOString(),
    tokens: siteTokens,
    primaryPage,
    pages: distilledPages,
    inventory: primaryPage.inventory,
    blueprint: primaryPage.blueprint,
  };
}
