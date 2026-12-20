import path from 'node:path';
import type { DistilledSite } from '../types/distill.js';
import type { NormalizedSiteCapture, SiteCapture } from '../types/ir.js';
import { crawlSite, DEFAULT_BREAKPOINTS } from '../stages/capture/index.js';
import { distillSite } from '../stages/distill/index.js';
import { normalizeSite } from '../stages/normalize/index.js';
import { writeJson } from './io.js';
import { writeSlimWunderkammerArtifacts } from './slim.js';

const DESKTOP_ONLY = DEFAULT_BREAKPOINTS.filter((bp) => bp.name === 'desktop');

export interface DesktopSlimOptions {
  outDir: string;
  executablePath?: string;
  saveIntermediates?: boolean;
  irDir?: string;
  technologyTags?: string[];
}

export interface DesktopSlimResult {
  siteCapture: SiteCapture;
  normalized: NormalizedSiteCapture;
  distilled: DistilledSite;
  outDir: string;
  files: string[];
}

export async function runDesktopSlimDistill(url: string, options: DesktopSlimOptions): Promise<DesktopSlimResult> {
  const outDir = path.resolve(options.outDir);
  const siteCapture = await crawlSite(url, {
    maxPages: 1,
    breakpoints: DESKTOP_ONLY,
    executablePath: options.executablePath,
  });
  const normalized = normalizeSite(siteCapture);
  const distilled = distillSite(normalized);
  const written = await writeSlimWunderkammerArtifacts(outDir, distilled, normalized, {
    technologyTags: options.technologyTags,
  });

  if (options.saveIntermediates) {
    const irDir = path.resolve(options.irDir ?? path.join(outDir, '.yoink-ir'));
    await writeJson(path.join(irDir, 'capture.json'), siteCapture);
    await writeJson(path.join(irDir, 'normalized.json'), normalized);
    await writeJson(path.join(irDir, 'distilled.json'), distilled);
  }

  return {
    siteCapture,
    normalized,
    distilled,
    outDir,
    files: written.files,
  };
}
