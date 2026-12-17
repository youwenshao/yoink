import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { computePngSsim } from '../../src/stages/verify/ssim.js';

function makeSolidPngBase64(w: number, h: number, r: number, g: number, b: number): string {
  const png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      png.data[idx] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png).toString('base64');
}

describe('windowed SSIM & diff heatmap', () => {
  it('returns 1.0 for identical PNGs and lower score with height penalty for divergent PNGs', () => {
    const a = makeSolidPngBase64(64, 64, 40, 80, 200);
    const same = computePngSsim(a, a);
    expect(same.ssim).toBe(1);
    expect(same.luminanceSsim).toBe(1);
    expect(same.heightRatio).toBe(1);
    expect(same.diffHeatmapBase64.length).toBeGreaterThan(20);

    const b = makeSolidPngBase64(64, 48, 220, 40, 40);
    const diff = computePngSsim(a, b);
    expect(diff.heightRatio).toBe(0.75);
    expect(diff.ssim).toBeLessThan(0.5);
  });
});
