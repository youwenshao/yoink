import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { distillSite } from '../../src/stages/distill/index.js';
import { SLIM_WUNDERKAMMER_FILES, writeSlimWunderkammerArtifacts } from '../../src/pipeline/slim.js';
import { makeMockNormalizedSite } from '../fixtures/mock-site.js';

describe('desktop-only slim wunderkammer output', () => {
  const tmpDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tmpDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
  });

  it('writes the five required slim files plus fonts/libraries and keeps raw IR out of the slim root', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'yoink-slim-'));
    tmpDirs.push(tmp);
    const normalized = makeMockNormalizedSite();
    const distilled = distillSite(normalized);

    const written = await writeSlimWunderkammerArtifacts(tmp, distilled, normalized, {
      technologyTags: ['GSAP'],
    });

    for (const file of SLIM_WUNDERKAMMER_FILES) {
      await expect(fs.stat(path.join(tmp, file))).resolves.toBeTruthy();
    }
    expect(written.files).toEqual(expect.arrayContaining([...SLIM_WUNDERKAMMER_FILES]));

    const tokens = JSON.parse(await fs.readFile(path.join(tmp, 'tokens.json'), 'utf8'));
    const components = JSON.parse(await fs.readFile(path.join(tmp, 'components.json'), 'utf8'));
    const blueprint = JSON.parse(await fs.readFile(path.join(tmp, 'blueprint.json'), 'utf8'));
    const meta = JSON.parse(await fs.readFile(path.join(tmp, 'meta.json'), 'utf8'));
    const png = await fs.readFile(path.join(tmp, 'desktop.png'));

    expect(tokens.version).toBe('1.0.0');
    expect(tokens.typography.fontFamilies.detectedOriginals).toEqual(expect.arrayContaining(['Fraunces', 'Inter']));
    expect(Array.isArray(components.components)).toBe(true);
    expect(components.components[0]?.canonicalNode).toBeUndefined();
    expect(blueprint.bands.length).toBeGreaterThan(0);
    expect(meta.status).toBe('succeeded');
    expect(meta.tool).toContain('desktop 1440x900 only');
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');

    const fonts = JSON.parse(await fs.readFile(path.join(tmp, 'fonts.json'), 'utf8'));
    const libraries = JSON.parse(await fs.readFile(path.join(tmp, 'libraries.json'), 'utf8'));
    expect(fonts.fonts.length).toBeGreaterThan(0);
    expect(libraries.libraries.some((l: { name: string }) => l.name === 'GSAP')).toBe(true);

    await expect(fs.stat(path.join(tmp, 'capture.json'))).rejects.toThrow();
    await expect(fs.stat(path.join(tmp, 'normalized.json'))).rejects.toThrow();
  });
});
