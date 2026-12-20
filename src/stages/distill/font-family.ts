const GENERIC_FONT_TOKENS = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'ui-rounded',
  'emoji',
  'math',
  'fangsong',
  '-apple-system',
  'blinkmacsystemfont',
  'segoe ui',
  'segoe ui emoji',
  'segoe ui symbol',
  'apple color emoji',
  'noto color emoji',
  'helvetica neue',
  'helvetica',
  'arial',
  'roboto',
  'sans',
]);

const SYSTEM_FONT_TOKENS = new Set([
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'ui-rounded',
  '-apple-system',
  'blinkmacsystemfont',
  'segoe ui',
  'helvetica neue',
  'helvetica',
  'arial',
  'roboto',
  'georgia',
  'cambria',
  'times new roman',
  'times',
  'courier new',
  'courier',
  'menlo',
  'monaco',
  'consolas',
  'sfmono-regular',
]);

export const GENERIC_STACKS = {
  sans: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  serif: 'Georgia, Cambria, "Times New Roman", Times, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
} as const;

export function parseFontStack(raw: string): string[] {
  return raw
    .split(',')
    .map((part) => part.trim().replace(/^['"]|['"]$/g, ''))
    .filter((part) => part.length > 0);
}

export function isGenericFontFamily(family: string): boolean {
  return GENERIC_FONT_TOKENS.has(family.trim().toLowerCase());
}

export function isSystemFontFamily(family: string): boolean {
  const lower = family.trim().toLowerCase();
  return SYSTEM_FONT_TOKENS.has(lower) || isGenericFontFamily(family);
}

/**
 * Picks the first non-generic family from a CSS font-family stack so real
 * webfont names survive even when the stack starts with system fallbacks.
 */
export function resolvePrimaryFontFamily(raw: string): string {
  const stack = parseFontStack(raw);
  const real = stack.find((family) => !isGenericFontFamily(family));
  return real || stack[0] || 'sans-serif';
}

function stackTokens(rawFamily: string): string[] {
  return parseFontStack(rawFamily).map((token) => token.toLowerCase());
}

/**
 * Classifies a family or stack into a generic CSS fallback bucket.
 * Matching is token-based so names like "Encode Sans" are not treated as mono
 * merely because they contain the substring "code".
 */
export function classifyGenericStack(rawFamily: string): { key: 'sans' | 'serif' | 'mono'; stack: string } {
  const tokens = stackTokens(rawFamily);
  const joined = tokens.join(' ');

  const isMono = tokens.some(
    (token) =>
      token === 'monospace' ||
      token === 'ui-monospace' ||
      token.includes('mono') ||
      token === 'courier' ||
      token === 'courier new' ||
      token === 'consolas' ||
      token === 'menlo' ||
      token === 'monaco' ||
      token === 'sfmono-regular' ||
      token.endsWith(' mono') ||
      token.startsWith('mono '),
  );
  if (isMono) {
    return { key: 'mono', stack: GENERIC_STACKS.mono };
  }

  const isSerif =
    tokens.some((token) => token === 'serif' || token === 'ui-serif') ||
    (joined.includes('serif') && !joined.includes('sans-serif') && !tokens.some((token) => token.includes('sans')));
  if (isSerif) {
    return { key: 'serif', stack: GENERIC_STACKS.serif };
  }

  return { key: 'sans', stack: GENERIC_STACKS.sans };
}
