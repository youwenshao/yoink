import fs from 'node:fs/promises';
import path from 'node:path';
import type { DistilledSite } from '../types/distill.js';
import type { NormalizedCapture, NormalizedSiteCapture } from '../types/ir.js';
import type { FontsManifest, LibrariesManifest, SlimComponentsFile, SlimMetaFile } from '../types/wunderkammer.js';
import { extractFontsManifest } from '../stages/distill/fonts.js';
import { extractLibrariesManifest } from '../stages/distill/libraries.js';
import { writeJson } from './io.js';

export const SLIM_WUNDERKAMMER_FILES = [
  'tokens.json',
  'components.json',
  'blueprint.json',
  'desktop.png',
  'meta.json',
] as const;

export function slugFromUrl(url: string): { host: string; slug: string } {
  try {
    const parsed = new URL(url);
    const host = parsed.host.replace(/^www\./, '');
    const slug = host.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'site';
    return { host, slug };
  } catch {
    return { host: 'localhost', slug: 'site' };
  }
}

export function slimComponentsFromDistilled(distilled: DistilledSite): SlimComponentsFile {
  return {
    components: distilled.inventory.components.map((comp) => ({
      id: comp.id,
      name: comp.name,
      semanticCategory: comp.semanticCategory,
      instanceCount: comp.instanceCount,
      isRepeated: comp.isRepeated,
      slots: comp.slots.map((slot) => ({
        name: slot.name,
        kind: slot.kind,
        required: slot.required,
      })),
      interactionStates: comp.interactionStates,
    })),
  };
}

export function slimBlueprintFromDistilled(distilled: DistilledSite): Record<string, unknown> {
  const bp = distilled.blueprint;
  return {
    url: bp.url,
    pathname: bp.pathname,
    viewportWidth: bp.viewportWidth,
    pageHeight: bp.pageHeight,
    bands: bp.bands.map((band) => ({
      id: band.id,
      index: band.index,
      role: band.role,
      rect: band.rect,
      domRootNodeIds: band.domRootNodeIds,
      visualBoundaryY: band.visualBoundaryY,
      domBoundaryY: band.domBoundaryY,
      agreementScore: band.agreementScore,
      layoutKind: band.layoutKind,
      columnCount: band.columnCount,
      componentInstanceIds: band.componentInstanceIds,
      hasCanvas: band.hasCanvas,
    })),
    multimodalAgreement: bp.multimodalAgreement,
    annotatedSvg: bp.annotatedSvg,
  };
}

function desktopBreakpoint(capture: NormalizedCapture) {
  return capture.breakpoints.desktop ?? Object.values(capture.breakpoints)[0];
}

export async function writeSlimWunderkammerArtifacts(
  outDir: string,
  distilled: DistilledSite,
  normalized: NormalizedSiteCapture | NormalizedCapture,
  options: {
    technologyTags?: string[];
    extraFonts?: FontsManifest;
    extraLibraries?: LibrariesManifest;
  } = {},
): Promise<{
  files: string[];
  fonts: FontsManifest;
  libraries: LibrariesManifest;
}> {
  await fs.mkdir(outDir, { recursive: true });
  const page: NormalizedCapture = 'pages' in normalized ? normalized.pages[0] : normalized;
  const bp = desktopBreakpoint(page);
  const { host, slug } = slugFromUrl(page.url);

  const fonts = options.extraFonts ?? extractFontsManifest(bp);
  const libraries = options.extraLibraries ?? extractLibrariesManifest(bp, options.technologyTags ?? []);

  const meta: SlimMetaFile = {
    url: page.url,
    host,
    slug,
    status: 'succeeded',
    stats: {
      title: page.title,
      components: distilled.inventory.components.length,
      palette_tokens: distilled.tokens.palette.tokens.length,
      typography_roles: distilled.tokens.typography.styles.length,
      bands: distilled.blueprint.bands.length,
      themePolarity: distilled.tokens.palette.themePolarity,
    },
    tool: 'youwenshao/yoink 0.1.0 (capture -> normalize -> distill; desktop 1440x900 only)',
  };

  await writeJson(path.join(outDir, 'tokens.json'), distilled.tokens);
  await writeJson(path.join(outDir, 'components.json'), slimComponentsFromDistilled(distilled));
  await writeJson(path.join(outDir, 'blueprint.json'), slimBlueprintFromDistilled(distilled));
  await writeJson(path.join(outDir, 'meta.json'), meta);
  await fs.writeFile(path.join(outDir, 'desktop.png'), Buffer.from(bp.viewportScreenshotBase64, 'base64'));
  await writeJson(path.join(outDir, 'fonts.json'), fonts);
  await writeJson(path.join(outDir, 'libraries.json'), libraries);

  return {
    files: [...SLIM_WUNDERKAMMER_FILES, 'fonts.json', 'libraries.json'],
    fonts,
    libraries,
  };
}
