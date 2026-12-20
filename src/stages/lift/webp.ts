import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import type { Rect } from '../../types/ir.js';

const MAX_BAND_HEIGHT = 900;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function cropPngToRect(
  pngBase64: string,
  rect: Rect,
  maxHeight = MAX_BAND_HEIGHT,
): Buffer {
  const src = PNG.sync.read(Buffer.from(pngBase64, 'base64'));
  const x = clamp(Math.round(rect.x), 0, Math.max(0, src.width - 1));
  const y = clamp(Math.round(rect.y), 0, Math.max(0, src.height - 1));
  const width = clamp(Math.round(rect.width) || src.width, 1, src.width - x);
  const height = clamp(Math.min(Math.round(rect.height) || src.height, maxHeight), 1, src.height - y);

  const cropped = new PNG({ width, height });
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const srcIdx = ((y + row) * src.width + (x + col)) * 4;
      const dstIdx = (row * width + col) * 4;
      cropped.data[dstIdx] = src.data[srcIdx];
      cropped.data[dstIdx + 1] = src.data[srcIdx + 1];
      cropped.data[dstIdx + 2] = src.data[srcIdx + 2];
      cropped.data[dstIdx + 3] = src.data[srcIdx + 3];
    }
  }
  return PNG.sync.write(cropped);
}

async function encodeWebpWithFfmpeg(pngBuffer: Buffer): Promise<Buffer> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yoink-webp-'));
  const pngPath = path.join(tmpDir, 'band.png');
  const webpPath = path.join(tmpDir, 'band.webp');
  try {
    await fs.writeFile(pngPath, pngBuffer);
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        'ffmpeg',
        ['-y', '-i', pngPath, '-c:v', 'libwebp', '-quality', '72', '-compression_level', '4', webpPath],
        { stdio: ['ignore', 'ignore', 'pipe'] },
      );
      let stderr = '';
      child.stderr.on('data', (chunk) => {
        stderr += String(chunk);
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg webp encode failed (${code}): ${stderr.slice(-400)}`));
      });
    });
    return await fs.readFile(webpPath);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

async function encodeWebpWithChrome(pngBuffer: Buffer): Promise<Buffer> {
  const { launchCaptureBrowser } = await import('../capture/browser.js');
  const browser = await launchCaptureBrowser();
  try {
    const page = await browser.newPage();
    const dataUri = `data:image/png;base64,${pngBuffer.toString('base64')}`;
    await page.setContent(`<html><body style="margin:0"><img id="band" src="${dataUri}" /></body></html>`);
    const img = page.locator('#band');
    await img.waitFor();
    return await img.screenshot({ type: 'webp', quality: 72 });
  } finally {
    await browser.close();
  }
}

export async function encodePngBufferToWebp(pngBuffer: Buffer): Promise<Buffer> {
  try {
    return await encodeWebpWithFfmpeg(pngBuffer);
  } catch {
    return encodeWebpWithChrome(pngBuffer);
  }
}

export async function cropScreenshotToWebp(
  pngBase64: string,
  rect: Rect,
  maxHeight = MAX_BAND_HEIGHT,
): Promise<Buffer> {
  const cropped = cropPngToRect(pngBase64, rect, maxHeight);
  return encodePngBufferToWebp(cropped);
}

export function isWebpBuffer(buf: Buffer): boolean {
  return buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
}
