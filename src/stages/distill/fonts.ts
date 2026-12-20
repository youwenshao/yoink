import type { BreakpointCapture } from '../../types/ir.js';
import type { FontManifestEntry, FontSourceKind, FontsManifest } from '../../types/wunderkammer.js';
import { isGenericFontFamily, isSystemFontFamily, resolvePrimaryFontFamily } from './font-family.js';

function hostFromUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    return new URL(raw, 'https://example.invalid').host || undefined;
  } catch {
    return undefined;
  }
}

export function classifyFontSource(
  urls: string[],
  family: string,
): { source: FontSourceKind; host?: string } {
  const joined = urls.join(' ').toLowerCase();
  if (joined.includes('fonts.googleapis.com') || joined.includes('fonts.gstatic.com')) {
    return { source: 'google' };
  }
  if (joined.includes('typekit.net') || joined.includes('adobe.com') || joined.includes('use.typekit')) {
    return { source: 'adobe' };
  }

  const firstHttp = urls.find((u) => /^https?:\/\//i.test(u) || u.startsWith('//'));
  if (firstHttp) {
    const host = hostFromUrl(firstHttp.startsWith('//') ? `https:${firstHttp}` : firstHttp);
    return { source: 'self-hosted', host };
  }

  if (urls.some((u) => u.startsWith('/') || u.startsWith('./') || u.startsWith('../'))) {
    return { source: 'self-hosted' };
  }

  if (isSystemFontFamily(family) || isGenericFontFamily(family) || urls.length === 0) {
    return { source: 'system' };
  }

  return { source: 'self-hosted' };
}

function collectFaceUrls(
  family: string,
  bp: Pick<BreakpointCapture, 'fontFaces' | 'stylesheetHrefs' | 'fonts'>,
): string[] {
  const urls: string[] = [];
  for (const face of bp.fontFaces ?? []) {
    if (face.family.toLowerCase() === family.toLowerCase()) {
      urls.push(...face.urls);
    }
  }
  const familyToken = family.toLowerCase().replace(/\s+/g, '+');
  for (const href of bp.stylesheetHrefs ?? []) {
    const lower = href.toLowerCase();
    if (
      (/fonts\.(googleapis|gstatic)\.com|typekit\.net/i.test(href) &&
        (lower.includes(family.toLowerCase()) || lower.includes(familyToken)))
    ) {
      urls.push(href);
    }
  }
  const loaded = (bp.fonts ?? []).find((f) => f.family.toLowerCase() === family.toLowerCase() && f.url);
  if (loaded?.url) urls.push(loaded.url);
  return urls;
}

function normalizeWeight(weight: string): string {
  const trimmed = weight.trim();
  if (!trimmed || trimmed === 'normal') return '400';
  if (trimmed === 'bold') return '700';
  return trimmed;
}

function normalizeStyle(style: string): string {
  const trimmed = style.trim().toLowerCase();
  return trimmed || 'normal';
}

export function extractFontsManifest(
  bp: Pick<BreakpointCapture, 'fonts' | 'fontFaces' | 'stylesheetHrefs' | 'root'>,
): FontsManifest {
  const entries = new Map<string, FontManifestEntry>();

  const consider = (familyRaw: string, weight: string, style: string, extraUrls: string[] = []) => {
    const family = familyRaw.replace(/['"]/g, '').trim();
    if (!family) return;
    const urls = [...extraUrls, ...collectFaceUrls(family, bp)];
    const classified = classifyFontSource(urls, family);
    const key = `${family.toLowerCase()}|${normalizeWeight(weight)}|${normalizeStyle(style)}`;
    if (entries.has(key)) return;
    const entry: FontManifestEntry = {
      family,
      weight: normalizeWeight(weight),
      style: normalizeStyle(style),
      source: classified.source,
    };
    if (classified.source === 'self-hosted' && classified.host) {
      entry.host = classified.host;
    }
    entries.set(key, entry);
  };

  for (const font of bp.fonts ?? []) {
    consider(font.family, font.weight, font.style, font.url ? [font.url] : []);
  }

  for (const face of bp.fontFaces ?? []) {
    consider(face.family, face.weight || '400', face.style || 'normal', face.urls);
  }

  const walk = (node: BreakpointCapture['root']) => {
    if (node.isVisible && node.directText.trim()) {
      const family = resolvePrimaryFontFamily(node.styles.fontFamily);
      consider(family, node.styles.fontWeight, node.styles.fontStyle);
    }
    for (const child of node.children) walk(child);
  };
  if (bp.root) walk(bp.root);

  const fonts = Array.from(entries.values()).sort((a, b) => {
    const fam = a.family.localeCompare(b.family);
    if (fam !== 0) return fam;
    return a.weight.localeCompare(b.weight);
  });

  return { fonts };
}
