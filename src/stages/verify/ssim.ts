import { PNG } from 'pngjs';

export interface SsimResult {
  ssim: number;
  luminanceSsim: number;
  heightRatio: number;
  widthA: number;
  heightA: number;
  widthB: number;
  heightB: number;
  diffHeatmapBase64: string;
}

// Standard Wang et al. (2004) SSIM constants for 8-bit dynamic range L = 255
const L = 255;
const C1 = (0.01 * L) ** 2; // 6.5025
const C2 = (0.03 * L) ** 2; // 58.5225

function computeChannelWindowSsim(
  bufA: Float64Array,
  bufB: Float64Array,
  width: number,
  height: number,
  windowSize = 8,
  stride = 4,
): number {
  if (width < windowSize || height < windowSize) {
    // Fallback global SSIM for tiny images
    const n = width * height;
    if (n === 0) return 1;
    let meanA = 0;
    let meanB = 0;
    for (let i = 0; i < n; i++) {
      meanA += bufA[i];
      meanB += bufB[i];
    }
    meanA /= n;
    meanB /= n;
    let varA = 0;
    let varB = 0;
    let cov = 0;
    for (let i = 0; i < n; i++) {
      const da = bufA[i] - meanA;
      const db = bufB[i] - meanB;
      varA += da * da;
      varB += db * db;
      cov += da * db;
    }
    varA /= n;
    varB /= n;
    cov /= n;
    return ((2 * meanA * meanB + C1) * (2 * cov + C2)) / ((meanA * meanA + meanB * meanB + C1) * (varA + varB + C2));
  }

  const winArea = windowSize * windowSize;
  let ssimSum = 0;
  let windows = 0;

  for (let y = 0; y <= height - windowSize; y += stride) {
    for (let x = 0; x <= width - windowSize; x += stride) {
      let sumA = 0;
      let sumB = 0;
      for (let wy = 0; wy < windowSize; wy++) {
        const rowOff = (y + wy) * width + x;
        for (let wx = 0; wx < windowSize; wx++) {
          const idx = rowOff + wx;
          sumA += bufA[idx];
          sumB += bufB[idx];
        }
      }
      const meanA = sumA / winArea;
      const meanB = sumB / winArea;

      let varA = 0;
      let varB = 0;
      let cov = 0;
      for (let wy = 0; wy < windowSize; wy++) {
        const rowOff = (y + wy) * width + x;
        for (let wx = 0; wx < windowSize; wx++) {
          const idx = rowOff + wx;
          const da = bufA[idx] - meanA;
          const db = bufB[idx] - meanB;
          varA += da * da;
          varB += db * db;
          cov += da * db;
        }
      }
      varA /= winArea;
      varB /= winArea;
      cov /= winArea;

      const num = (2 * meanA * meanB + C1) * (2 * cov + C2);
      const den = (meanA * meanA + meanB * meanB + C1) * (varA + varB + C2);
      ssimSum += den > 0 ? num / den : 1;
      windows++;
    }
  }

  return windows > 0 ? ssimSum / windows : 1;
}

/**
 * Computes windowed SSIM (Wang et al. 2004, 8x8 windows) over RGB + luminance channels,
 * applies an explicit height/width ratio penalty if page dimensions differ,
 * and emits a visual diff heatmap PNG highlighting pixel divergences in red/magenta.
 */
export function computePngSsim(pngABase64: string, pngBBase64: string): SsimResult {
  const pngA = PNG.sync.read(Buffer.from(pngABase64, 'base64'));
  const pngB = PNG.sync.read(Buffer.from(pngBBase64, 'base64'));

  const commonW = Math.min(pngA.width, pngB.width);
  const commonH = Math.min(pngA.height, pngB.height);
  const totalPixels = commonW * commonH;

  const rA = new Float64Array(totalPixels);
  const gA = new Float64Array(totalPixels);
  const bA = new Float64Array(totalPixels);
  const yA = new Float64Array(totalPixels);

  const rB = new Float64Array(totalPixels);
  const gB = new Float64Array(totalPixels);
  const bB = new Float64Array(totalPixels);
  const yB = new Float64Array(totalPixels);

  const diffPng = new PNG({ width: commonW, height: commonH });

  for (let y = 0; y < commonH; y++) {
    for (let x = 0; x < commonW; x++) {
      const idxA = (y * pngA.width + x) * 4;
      const idxB = (y * pngB.width + x) * 4;
      const p = y * commonW + x;

      const ar = pngA.data[idxA];
      const ag = pngA.data[idxA + 1];
      const ab = pngA.data[idxA + 2];

      const br = pngB.data[idxB];
      const bg = pngB.data[idxB + 1];
      const bb = pngB.data[idxB + 2];

      rA[p] = ar;
      gA[p] = ag;
      bA[p] = ab;
      yA[p] = 0.299 * ar + 0.587 * ag + 0.114 * ab;

      rB[p] = br;
      gB[p] = bg;
      bB[p] = bb;
      yB[p] = 0.299 * br + 0.587 * bg + 0.114 * bb;

      // Heatmap: blend grayscale original with red highlight proportional to RGB error
      const delta = (Math.abs(ar - br) + Math.abs(ag - bg) + Math.abs(ab - bb)) / (3 * 255);
      const gray = Math.round(yA[p] * 0.45);
      const outIdx = p * 4;
      if (delta > 0.03) {
        diffPng.data[outIdx] = Math.min(255, Math.round(120 + delta * 135));
        diffPng.data[outIdx + 1] = Math.round(gray * 0.4);
        diffPng.data[outIdx + 2] = Math.round(delta * 160);
        diffPng.data[outIdx + 3] = 255;
      } else {
        diffPng.data[outIdx] = gray + 100;
        diffPng.data[outIdx + 1] = gray + 100;
        diffPng.data[outIdx + 2] = gray + 100;
        diffPng.data[outIdx + 3] = 255;
      }
    }
  }

  const ssimR = computeChannelWindowSsim(rA, rB, commonW, commonH);
  const ssimG = computeChannelWindowSsim(gA, gB, commonW, commonH);
  const ssimB = computeChannelWindowSsim(bA, bB, commonW, commonH);
  const lumSsim = computeChannelWindowSsim(yA, yB, commonW, commonH);

  const heightRatio =
    Math.min(pngA.height, pngB.height) / Math.max(1, Math.max(pngA.height, pngB.height));
  const widthRatio =
    Math.min(pngA.width, pngB.width) / Math.max(1, Math.max(pngA.width, pngB.width));

  const rawColorSsim = (ssimR + ssimG + ssimB + lumSsim) / 4;
  const penalized = Math.max(0, Math.min(1, rawColorSsim * heightRatio * widthRatio));
  const diffBuf = PNG.sync.write(diffPng);

  return {
    ssim: Math.round(penalized * 10000) / 10000,
    luminanceSsim: Math.round(Math.max(0, Math.min(1, lumSsim)) * 10000) / 10000,
    heightRatio: Math.round(heightRatio * 10000) / 10000,
    widthA: pngA.width,
    heightA: pngA.height,
    widthB: pngB.width,
    heightB: pngB.height,
    diffHeatmapBase64: diffBuf.toString('base64'),
  };
}
