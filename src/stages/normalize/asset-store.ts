import crypto from 'node:crypto';
import type { AssetEntry, AssetManifest, RawAsset } from '../../types/ir.js';

export function hashBytes(buf: Buffer): string {
  const hex = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
  return `sha256:${hex}`;
}

export function hashString(text: string): string {
  return hashBytes(Buffer.from(text, 'utf8'));
}

export function detectMimeFromDataUri(dataUri: string): string {
  const match = /^data:([^;,]+)[;,]/.exec(dataUri);
  return match ? match[1] : 'application/octet-stream';
}

export function dataUriToBase64(dataUri: string): { mimeType: string; base64: string } | null {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUri);
  if (!match) return null;
  const mimeType = match[1] || 'application/octet-stream';
  const isBase64 = Boolean(match[2]);
  const payload = match[3] || '';
  if (isBase64) {
    return { mimeType, base64: payload };
  }
  const decoded = decodeURIComponent(payload);
  return { mimeType, base64: Buffer.from(decoded, 'utf8').toString('base64') };
}

export class ContentAddressedAssetStore {
  private manifest: AssetManifest = {};
  private urlToHash = new Map<string, string>();
  private deduplicatedCount = 0;

  addRawAsset(raw: RawAsset): string {
    const buf = Buffer.from(raw.base64, 'base64');
    const hash = hashBytes(buf);
    const mimeType = raw.mimeType || 'application/octet-stream';
    const dataUri = `data:${mimeType};base64,${raw.base64}`;

    const existing = this.manifest[hash];
    if (existing) {
      if (raw.url && !existing.originalUrls.includes(raw.url)) {
        existing.originalUrls.push(raw.url);
        this.deduplicatedCount++;
      }
      if (raw.url) {
        this.urlToHash.set(raw.url, hash);
      }
      return hash;
    }

    const entry: AssetEntry = {
      hash,
      kind: raw.kind,
      mimeType,
      byteLength: buf.byteLength,
      dataUri,
      originalUrls: raw.url ? [raw.url] : [],
      fontFamily: raw.fontFamily,
      fontWeight: raw.fontWeight,
      fontStyle: raw.fontStyle,
    };
    this.manifest[hash] = entry;
    if (raw.url) {
      this.urlToHash.set(raw.url, hash);
    }
    return hash;
  }

  addDataUri(dataUri: string, kind: RawAsset['kind'], sourceUrl?: string): string | null {
    const parsed = dataUriToBase64(dataUri);
    if (!parsed) return null;
    const buf = Buffer.from(parsed.base64, 'base64');
    return this.addRawAsset({
      url: sourceUrl || '',
      kind,
      mimeType: parsed.mimeType,
      base64: buf.toString('base64'),
      byteLength: buf.byteLength,
    });
  }

  addSvgMarkup(svgMarkup: string, sourceUrl?: string): string {
    const buf = Buffer.from(svgMarkup, 'utf8');
    return this.addRawAsset({
      url: sourceUrl || '',
      kind: 'svg',
      mimeType: 'image/svg+xml',
      base64: buf.toString('base64'),
      byteLength: buf.byteLength,
    });
  }

  resolveUrl(url: string): string | undefined {
    if (!url) return undefined;
    if (url.startsWith('data:')) {
      return this.addDataUri(url, 'image', url) || undefined;
    }
    const direct = this.urlToHash.get(url);
    if (direct) return direct;
    // Try stripped query/fragment match if exact match failed
    try {
      const stripped = url.split('#')[0];
      const byStripped = this.urlToHash.get(stripped);
      if (byStripped) return byStripped;
    } catch {
      // ignore
    }
    return undefined;
  }

  getManifest(): AssetManifest {
    return { ...this.manifest };
  }

  getUrlMap(): Record<string, string> {
    return Object.fromEntries(this.urlToHash.entries());
  }

  getDeduplicatedCount(): number {
    return this.deduplicatedCount;
  }

  getTotalBytes(): number {
    let total = 0;
    for (const entry of Object.values(this.manifest)) {
      total += entry.byteLength;
    }
    return total;
  }
}
