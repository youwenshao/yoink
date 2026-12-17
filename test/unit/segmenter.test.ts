import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { segmentPageMultimodal } from '../../src/stages/distill/segmenter.js';
import { makeNode } from '../fixtures/mock-ir.js';

function makeTwoBandPngBase64(): string {
  const png = new PNG({ width: 400, height: 400 });
  for (let y = 0; y < 400; y++) {
    const isTop = y < 100;
    for (let x = 0; x < 400; x++) {
      const idx = (y * 400 + x) * 4;
      png.data[idx] = isTop ? 255 : 240;
      png.data[idx + 1] = isTop ? 255 : 245;
      png.data[idx + 2] = isTop ? 255 : 255;
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png).toString('base64');
}

describe('multimodal layout segmenter', () => {
  it('fuses PNG visual bands with DOM landmarks and renders blueprint SVG', () => {
    const root = makeNode({
      id: 'body',
      tag: 'body',
      rect: { x: 0, y: 0, width: 1440, height: 400 },
      children: [
        makeNode({ id: 'hdr', tag: 'header', rect: { x: 0, y: 0, width: 1440, height: 96 } }),
        makeNode({
          id: 'hero',
          tag: 'section',
          semanticHints: ['hero'],
          rect: { x: 0, y: 100, width: 1440, height: 300 },
          children: [makeNode({ id: 'h1', tag: 'h1', directText: 'Hero Title', rect: { x: 40, y: 140, width: 500, height: 50 } })],
        }),
      ],
    });

    const bp = segmentPageMultimodal(
      'https://example.test/',
      '/',
      root,
      makeTwoBandPngBase64(),
      1440,
      400,
      [],
    );

    expect(bp.bands.length).toBe(2);
    expect(bp.bands[0].role).toBe('header');
    expect(bp.bands[1].role).toBe('hero');
    expect(bp.multimodalAgreement).toBeGreaterThan(0.8);
    expect(bp.annotatedSvg).toContain('<svg');
    expect(bp.annotatedSvg).toContain('hero');
  });
});
