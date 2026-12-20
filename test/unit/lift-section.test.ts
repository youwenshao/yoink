import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { auditNeutralization, collectVisibleTextsFromTree } from '../../src/stages/lift/neutralizer.js';
import { emitLiftedSection, selectBands } from '../../src/stages/lift/section-emitter.js';
import { isWebpBuffer } from '../../src/stages/lift/webp.js';
import { runLiftSection } from '../../src/pipeline/lift-section.js';
import { writeJson } from '../../src/pipeline/io.js';
import { makeMockDistilledSite, makeMockNormalizedSite } from '../fixtures/mock-site.js';

describe('lift-section emission', () => {
  const tmpDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tmpDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
  });

  it('selects hero by default and supports nav/footer/all selectors', () => {
    const distilled = makeMockDistilledSite();
    const hero = selectBands(distilled.blueprint.bands, ['hero']);
    expect(hero.length).toBeGreaterThanOrEqual(1);
    expect(hero.every((b) => b.role === 'hero')).toBe(true);

    const nav = selectBands(distilled.blueprint.bands, ['nav']);
    expect(nav.some((b) => b.role === 'header')).toBe(true);

    const footer = selectBands(distilled.blueprint.bands, ['footer']);
    expect(footer.some((b) => b.role === 'footer')).toBe(true);

    const all = selectBands(distilled.blueprint.bands, ['all']);
    expect(all.length).toBe(distilled.blueprint.bands.length);
  });

  it('emits per-node Tailwind TSX, metadata JSON, and enforces neutralization caps', () => {
    const normalized = makeMockNormalizedSite();
    const distilled = makeMockDistilledSite();
    const bp = normalized.pages[0].breakpoints.desktop;
    const hero = selectBands(distilled.blueprint.bands, ['hero'])[0];
    expect(hero).toBeDefined();

    const emitted = emitLiftedSection({
      band: hero,
      root: bp.root,
      tokens: distilled.tokens,
      animations: bp.animations,
      stateDeltas: bp.stateDeltas,
    });

    expect(emitted.tsx.content).toContain('className=');
    expect(emitted.tsx.content).toContain('data-media-slot="true"');
    expect(emitted.tsx.content).not.toContain('Observability infrastructure engineered');
    expect(emitted.tsx.content).not.toContain('https://origin.example');
    expect(emitted.tsx.content).not.toContain('data:image');
    expect(Buffer.byteLength(emitted.tsx.content, 'utf8')).toBeLessThanOrEqual(8 * 1024);

    expect(emitted.meta.band_id).toBe(hero.id);
    expect(emitted.meta.role).toBe('hero');
    expect(emitted.meta.column_count).toBeGreaterThanOrEqual(1);
    expect(emitted.meta.typography_roles.length).toBeGreaterThan(0);
    expect(emitted.meta.motion.some((m) => m.nodeId === 'hero-badge')).toBe(true);

    const texts = collectVisibleTextsFromTree(bp.root);
    const audit = auditNeutralization([emitted.tsx, emitted.json], texts, 'https://origin.example');
    expect(audit.passed).toBe(true);
    expect(audit.verbatimThreeGramMatches).toHaveLength(0);
    expect(audit.externalUrlLeaks).toHaveLength(0);
    expect(audit.binaryAssetLeaks).toHaveLength(0);
  });

  it('writes sections/<band-id>.tsx/json/webp from a local normalized capture', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'yoink-lift-section-'));
    tmpDirs.push(tmp);
    const captureDir = path.join(tmp, 'capture');
    const outDir = path.join(tmp, 'out');
    await fs.mkdir(captureDir, { recursive: true });
    await writeJson(path.join(captureDir, 'normalized.json'), makeMockNormalizedSite());

    const result = await runLiftSection(captureDir, {
      outDir,
      bands: ['hero'],
    });

    expect(result.neutralizationPassed).toBe(true);
    expect(result.bands.length).toBeGreaterThanOrEqual(1);
    const bandId = result.bands[0];
    const tsx = await fs.readFile(path.join(outDir, 'sections', `${bandId}.tsx`), 'utf8');
    const json = JSON.parse(await fs.readFile(path.join(outDir, 'sections', `${bandId}.json`), 'utf8'));
    const webp = await fs.readFile(path.join(outDir, 'sections', `${bandId}.webp`));

    expect(tsx).toContain('export const');
    expect(json.band_id).toBe(bandId);
    expect(json.role).toBe('hero');
    expect(isWebpBuffer(webp)).toBe(true);
    expect(webp.byteLength).toBeGreaterThan(20);

    const fonts = JSON.parse(await fs.readFile(path.join(outDir, 'fonts.json'), 'utf8'));
    expect(fonts.fonts.some((f: { family: string; source: string }) => f.family === 'Fraunces' && f.source === 'google')).toBe(true);
    const libraries = JSON.parse(await fs.readFile(path.join(outDir, 'libraries.json'), 'utf8'));
    expect(libraries.libraries.some((lib: { name: string }) => lib.name === 'GSAP')).toBe(true);
    expect(libraries.libraries.some((lib: { name: string }) => lib.name === 'Lenis')).toBe(true);
  });
});
