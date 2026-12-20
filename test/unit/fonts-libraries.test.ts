import { describe, expect, it } from 'vitest';
import { classifyFontSource, extractFontsManifest } from '../../src/stages/distill/fonts.js';
import { extractLibrariesManifest } from '../../src/stages/distill/libraries.js';
import { classifyGenericStack, extractTypeScale, resolvePrimaryFontFamily } from '../../src/stages/distill/type-scale.js';
import { makeMockNormalizedSite } from '../fixtures/mock-site.js';
import { makeNode } from '../fixtures/mock-ir.js';

describe('fonts.json extractor', () => {
  it('classifies google, adobe, self-hosted, and system sources without font bytes', () => {
    expect(classifyFontSource(['https://fonts.gstatic.com/s/inter/v12.woff2'], 'Inter').source).toBe('google');
    expect(classifyFontSource(['https://use.typekit.net/abc.css'], 'Neue Haas Grotesk').source).toBe('adobe');
    expect(classifyFontSource(['https://cdn.shop.test/fonts/brand.woff2'], 'Brand Sans')).toEqual({
      source: 'self-hosted',
      host: 'cdn.shop.test',
    });
    expect(classifyFontSource([], 'system-ui').source).toBe('system');
  });

  it('emits document.fonts families with source metadata and no file bytes', () => {
    const bp = makeMockNormalizedSite().pages[0].breakpoints.desktop;
    const manifest = extractFontsManifest(bp);
    const fraunces = manifest.fonts.find((f) => f.family === 'Fraunces' && f.weight === '800');
    const inter = manifest.fonts.find((f) => f.family === 'Inter');
    expect(fraunces).toMatchObject({ family: 'Fraunces', weight: '800', style: 'normal', source: 'google' });
    expect(inter).toMatchObject({ family: 'Inter', source: 'google' });
    const serialized = JSON.stringify(manifest);
    expect(serialized).not.toMatch(/data:font\//);
    expect(serialized).not.toMatch(/woff2/);
    expect(serialized).not.toMatch(/https?:\/\//);
  });
});

describe('libraries.json extractor', () => {
  it('detects motion/scroll libraries from script hosts and runtime globals', () => {
    const bp = makeMockNormalizedSite().pages[0].breakpoints.desktop;
    const manifest = extractLibrariesManifest(bp, ['WebGL', 'Awwwards SOTD']);
    expect(manifest.libraries.map((l) => l.name)).toEqual(expect.arrayContaining(['GSAP', 'Lenis', 'WebGL']));
    expect(manifest.technologyTags).toEqual(['WebGL', 'Awwwards SOTD']);
    expect(JSON.stringify(manifest)).not.toMatch(/https?:\/\//);
  });
});

describe('typography metadata keeps real families', () => {
  it('does not collapse webfont names to generic stacks', () => {
    expect(resolvePrimaryFontFamily('system-ui, "Fraunces", Georgia, serif')).toBe('Fraunces');
    expect(resolvePrimaryFontFamily('"Inter", sans-serif')).toBe('Inter');
    expect(classifyGenericStack('Encode Sans').key).toBe('sans');
    expect(classifyGenericStack('Fraunces').key).toBe('sans');
    expect(classifyGenericStack('"Source Serif 4", serif').key).toBe('serif');

    const root = makeNode({
      id: 'body',
      tag: 'body',
      children: [
        makeNode(
          { id: 'h1', tag: 'h1', directText: 'Display Hero Heading' },
          { fontSize: '48px', fontWeight: '800', fontFamily: 'system-ui, "Fraunces", Georgia, serif' },
        ),
        makeNode(
          { id: 'p', tag: 'p', directText: 'Longer body paragraph text representing the baseline reading cadence across pages.' },
          { fontSize: '16px', fontFamily: 'system-ui, "Inter", sans-serif' },
        ),
      ],
    });
    const scale = extractTypeScale([root]);
    expect(scale.fontFamilies.detectedOriginals).toEqual(expect.arrayContaining(['Fraunces', 'Inter']));
    expect(scale.fontFamilies.resolved?.sans).toBeTruthy();
    expect(scale.styles.some((s) => s.fontFamily === 'Fraunces' || s.fontFamily === 'Inter')).toBe(true);
    expect(scale.styles.every((s) => s.fontFamily !== s.genericStack)).toBe(true);
  });
});
