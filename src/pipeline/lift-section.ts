import fs from 'node:fs/promises';
import path from 'node:path';
import type { DistilledSite } from '../types/distill.js';
import type { NormalizedCapture, NormalizedSiteCapture, SiteCapture } from '../types/ir.js';
import type { GeneratedFile } from '../types/lift.js';
import type { LiftSectionOptions, LiftSectionResult } from '../types/wunderkammer.js';
import { crawlSite, DEFAULT_BREAKPOINTS } from '../stages/capture/index.js';
import { distillSite } from '../stages/distill/index.js';
import { extractFontsManifest } from '../stages/distill/fonts.js';
import { extractLibrariesManifest } from '../stages/distill/libraries.js';
import { auditNeutralization, collectVisibleTextsFromTree } from '../stages/lift/neutralizer.js';
import {
  bandCropRect,
  emitLiftedSection,
  selectBands,
} from '../stages/lift/section-emitter.js';
import { cropScreenshotToWebp } from '../stages/lift/webp.js';
import { normalizeSite } from '../stages/normalize/index.js';
import { readJson, writeJson } from './io.js';
import { writeSlimWunderkammerArtifacts } from './slim.js';

const DESKTOP_BREAKPOINT = DEFAULT_BREAKPOINTS.filter((bp) => bp.name === 'desktop');

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function loadLocalCapture(target: string): Promise<{
  capture?: SiteCapture;
  normalized?: NormalizedSiteCapture;
  distilled?: DistilledSite;
  sourceDir: string;
}> {
  const resolved = path.resolve(target);
  const stat = await fs.stat(resolved);
  const sourceDir = stat.isDirectory() ? resolved : path.dirname(resolved);

  const candidates = {
    capture: [
      path.join(sourceDir, 'capture.json'),
      path.join(sourceDir, '.yoink-ir', 'capture.json'),
      resolved.endsWith('capture.json') ? resolved : '',
    ],
    normalized: [
      path.join(sourceDir, 'normalized.json'),
      path.join(sourceDir, '.yoink-ir', 'normalized.json'),
      resolved.endsWith('normalized.json') ? resolved : '',
    ],
    distilled: [
      path.join(sourceDir, 'distilled.json'),
      path.join(sourceDir, '.yoink-ir', 'distilled.json'),
      resolved.endsWith('distilled.json') ? resolved : '',
    ],
  };

  const result: {
    capture?: SiteCapture;
    normalized?: NormalizedSiteCapture;
    distilled?: DistilledSite;
    sourceDir: string;
  } = { sourceDir };

  for (const file of candidates.normalized) {
    if (file && (await pathExists(file))) {
      result.normalized = await readJson<NormalizedSiteCapture>(file);
      break;
    }
  }
  for (const file of candidates.capture) {
    if (file && (await pathExists(file))) {
      result.capture = await readJson<SiteCapture>(file);
      break;
    }
  }
  for (const file of candidates.distilled) {
    if (file && (await pathExists(file))) {
      result.distilled = await readJson<DistilledSite>(file);
      break;
    }
  }

  if (!result.normalized && !result.capture) {
    throw new Error(`No capture.json or normalized.json found in ${sourceDir}`);
  }
  return result;
}

function asSiteNormalized(
  normalized: NormalizedSiteCapture | NormalizedCapture,
  originFallback: string,
): NormalizedSiteCapture {
  if ('pages' in normalized && Array.isArray(normalized.pages)) return normalized;
  const page = normalized as NormalizedCapture;
  return {
    entryUrl: page.url,
    origin: originFallback,
    capturedAt: page.capturedAt,
    pages: [page],
    sharedAssets: page.assets,
  };
}

export async function runLiftSection(target: string, options: LiftSectionOptions): Promise<LiftSectionResult> {
  const outDir = path.resolve(options.outDir);
  await fs.mkdir(outDir, { recursive: true });

  let siteCapture: SiteCapture | undefined;
  let normalized: NormalizedSiteCapture;
  let distilled: DistilledSite | undefined;

  if (isHttpUrl(target)) {
    siteCapture = await crawlSite(target, {
      maxPages: 1,
      breakpoints: DESKTOP_BREAKPOINT,
      executablePath: options.executablePath,
    });
    normalized = normalizeSite(siteCapture);
    distilled = distillSite(normalized);
  } else {
    const local = await loadLocalCapture(target);
    siteCapture = local.capture;
    if (local.normalized) {
      normalized = asSiteNormalized(local.normalized, local.normalized.origin ?? 'http://localhost');
    } else if (local.capture) {
      normalized = normalizeSite(local.capture);
    } else {
      throw new Error(`Unable to load capture from ${target}`);
    }
    distilled = local.distilled ?? distillSite(normalized);
  }

  const page = normalized.pages[0];
  const bp = page.breakpoints.desktop ?? Object.values(page.breakpoints)[0];
  const fonts = extractFontsManifest(bp);
  const libraries = extractLibrariesManifest(bp, options.technologyTags ?? []);

  if (options.slimWunderkammer) {
    await writeSlimWunderkammerArtifacts(outDir, distilled, normalized, {
      technologyTags: options.technologyTags,
      extraFonts: fonts,
      extraLibraries: libraries,
    });
  } else {
    await writeJson(path.join(outDir, 'fonts.json'), fonts);
    await writeJson(path.join(outDir, 'libraries.json'), libraries);
  }

  const selected = selectBands(distilled.blueprint.bands, options.bands ?? ['hero']);
  if (selected.length === 0) {
    throw new Error(`No bands matched selectors: ${(options.bands ?? ['hero']).join(', ')}`);
  }

  const sectionsDir = path.join(outDir, 'sections');
  await fs.mkdir(sectionsDir, { recursive: true });

  const generated: GeneratedFile[] = [];
  const written: string[] = [];

  for (const band of selected) {
    const emitted = emitLiftedSection({
      band,
      root: bp.root,
      tokens: distilled.tokens,
      animations: bp.animations,
      stateDeltas: bp.stateDeltas,
    });
    generated.push(emitted.tsx, emitted.json);
    await fs.writeFile(path.join(outDir, emitted.tsx.path), emitted.tsx.content, 'utf8');
    await fs.writeFile(path.join(outDir, emitted.json.path), emitted.json.content, 'utf8');
    written.push(emitted.tsx.path, emitted.json.path);

    const cropRect = bandCropRect(band, bp.breakpoint.width, bp.scrollHeight);
    const screenshot = bp.fullPageScreenshotBase64 || bp.viewportScreenshotBase64;
    const webp = await cropScreenshotToWebp(screenshot, cropRect, 900);
    const webpRel = `sections/${band.id}.webp`;
    await fs.writeFile(path.join(outDir, webpRel), webp);
    written.push(webpRel);
  }

  const originalTexts = collectVisibleTextsFromTree(bp.root);
  let origin: string | undefined;
  try {
    origin = new URL(page.url).origin;
  } catch {
    origin = undefined;
  }
  const neutralizationAudit = auditNeutralization(generated, originalTexts, origin);
  await writeJson(path.join(outDir, 'neutralization-report.json'), neutralizationAudit);
  written.push('fonts.json', 'libraries.json', 'neutralization-report.json');

  if (!neutralizationAudit.passed) {
    throw new Error(
      `auditNeutralization() failed for lifted sections: ${JSON.stringify({
        trigrams: neutralizationAudit.verbatimThreeGramMatches.slice(0, 5),
        urls: neutralizationAudit.externalUrlLeaks.slice(0, 5),
        binaries: neutralizationAudit.binaryAssetLeaks.slice(0, 5),
      })}`,
    );
  }

  if (options.saveIntermediates) {
    const irDir = path.resolve(options.irDir ?? path.join(outDir, '.yoink-ir'));
    if (siteCapture) await writeJson(path.join(irDir, 'capture.json'), siteCapture);
    await writeJson(path.join(irDir, 'normalized.json'), normalized);
    await writeJson(path.join(irDir, 'distilled.json'), distilled);
  }

  return {
    outDir,
    bands: selected.map((b) => b.id),
    neutralizationPassed: neutralizationAudit.passed,
    files: written,
  };
}
