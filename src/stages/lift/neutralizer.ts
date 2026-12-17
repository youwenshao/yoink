import type { ComputedNode } from '../../types/ir.js';
import type { GeneratedFile, NeutralizationAudit } from '../../types/lift.js';

/**
 * Architectural domain-neutral vocabulary pools used exclusively for
 * length-matched placeholder synthesis. Intentionally generic system/structural
 * phrasing so zero verbatim copy from target websites is ever emitted.
 */
const ARCH_WORD_POOL: Record<string, string[]> = {
  title: [
    'Modular', 'System', 'Architecture', 'Layout', 'Primary', 'Block', 'Component',
    'Container', 'Grid', 'Surface', 'Pattern', 'Rhythm', 'Structure', 'Frame',
    'Interface', 'Signal', 'Module', 'Section', 'Viewport', 'Canvas',
  ],
  description: [
    'Structured', 'placeholder', 'copy', 'calibrated', 'to', 'match', 'the',
    'measured', 'typographic', 'rhythm', 'and', 'line', 'length', 'of', 'this',
    'layout', 'slot', 'across', 'responsive', 'breakpoints', 'without',
    'preserving', 'original', 'domain', 'verbiage', 'or', 'assets',
  ],
  badge: ['Status', 'Badge', 'Tier', 'Tag', 'Phase', 'Active', 'Label'],
  action: ['Trigger', 'Action', 'Explore', 'Inspect', 'Continue', 'Select'],
  label: ['Meta', 'Index', 'Unit', 'Metric', 'Field', 'Item', 'Token', 'Slot'],
  brand: ['Template', 'Blueprint', 'Skeleton', 'Workspace'],
};

/**
 * Generates deterministic, length- and word-count-matched architectural placeholder text.
 */
export function generateNeutralPlaceholder(
  kind: 'title' | 'description' | 'badge' | 'action' | 'label' | 'brand',
  targetWordCount = 4,
  targetCharLength = 24,
  seed = 0,
): string {
  const pool = ARCH_WORD_POOL[kind] || ARCH_WORD_POOL.label;
  const count = Math.max(1, Math.min(28, targetWordCount));
  const words: string[] = [];

  for (let i = 0; i < count; i++) {
    words.push(pool[(seed + i * 3) % pool.length]);
  }

  let result = words.join(' ');
  // Adjust character length gently without inventing odd gibberish
  while (result.length < targetCharLength * 0.65 && words.length < 28) {
    words.push(pool[(seed + words.length * 5) % pool.length]);
    result = words.join(' ');
  }
  if (result.length > Math.max(12, targetCharLength * 1.35) && words.length > 2) {
    while (words.length > 2 && words.join(' ').length > targetCharLength * 1.25) {
      words.pop();
    }
    result = words.join(' ');
  }

  return result;
}

export function collectVisibleTextsFromTree(node: ComputedNode, out: string[] = []): string[] {
  if (node.isVisible && node.directText.trim().length > 0) {
    out.push(node.directText.trim());
  }
  for (const c of node.children) {
    collectVisibleTextsFromTree(c, out);
  }
  return out;
}

function tokenizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function extractThreeGrams(words: string[]): Set<string> {
  const grams = new Set<string>();
  for (let i = 0; i <= words.length - 3; i++) {
    grams.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
  }
  return grams;
}

function stripTsxCommentsAndImports(content: string): string {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/.*$/gm, ' ')
    .replace(/import\s+[^;]+;/g, ' ');
}

/**
 * Programmatic neutralization gate verifying zero verbatim 3-gram overlap,
 * zero target-origin external URLs, and zero embedded original binary image/font data URIs.
 */
export function auditNeutralization(
  files: GeneratedFile[],
  originalVisibleTexts: string[],
  originalOrigin?: string,
): NeutralizationAudit {
  const sourceWordSet = new Set<string>();
  const sourceThreeGrams = new Set<string>();

  for (const line of originalVisibleTexts) {
    const words = tokenizeWords(line);
    for (const w of words) sourceWordSet.add(w);
    for (const g of extractThreeGrams(words)) {
      sourceThreeGrams.add(g);
    }
  }

  const verbatimThreeGramMatches: NeutralizationAudit['verbatimThreeGramMatches'] = [];
  const externalUrlLeaks: NeutralizationAudit['externalUrlLeaks'] = [];
  const binaryAssetLeaks: NeutralizationAudit['binaryAssetLeaks'] = [];

  const normalizedOrigin = originalOrigin ? originalOrigin.replace(/\/+$/, '').toLowerCase() : null;

  for (const file of files) {
    if (file.kind === 'glsl') continue; // GLSL shaders are preserved intentionally for CanvasStage

    const cleanBody =
      file.kind === 'tsx' || file.kind === 'ts'
        ? stripTsxCommentsAndImports(file.content)
        : file.content;

    // 1. Check 3-gram verbatim overlap on prose/literals
    if (file.kind === 'tsx' || file.kind === 'html' || file.kind === 'json') {
      const fileWords = tokenizeWords(cleanBody);
      const fileGrams = extractThreeGrams(fileWords);
      for (const gram of fileGrams) {
        if (sourceThreeGrams.has(gram)) {
          verbatimThreeGramMatches.push({ file: file.path, trigram: gram });
        }
      }
    }

    // 2. Check external target-origin URLs (skip schema/docs URLs like w3.org, tailwindcss.com)
    const urls = file.content.match(/https?:\/\/[^\s"'`<>)]+/gi) || [];
    for (const u of urls) {
      const lower = u.toLowerCase();
      if (lower.includes('w3.org/2000/svg')) continue;
      if (normalizedOrigin && lower.startsWith(normalizedOrigin)) {
        externalUrlLeaks.push({ file: file.path, url: u });
      } else if (!lower.includes('example.invalid')) {
        externalUrlLeaks.push({ file: file.path, url: u });
      }
    }

    // 3. Check embedded original raster image or copyrighted font binaries
    const binaryDataUri = /data:(image\/(png|jpeg|jpg|webp|gif|avif)|font\/|application\/font)[^"'\s)]+/gi;
    const binMatches = file.content.match(binaryDataUri);
    if (binMatches && binMatches.length > 0) {
      binaryAssetLeaks.push({
        file: file.path,
        detail: `Found ${binMatches.length} embedded binary data URI(s)`,
      });
    }
  }

  return {
    passed:
      verbatimThreeGramMatches.length === 0 &&
      externalUrlLeaks.length === 0 &&
      binaryAssetLeaks.length === 0,
    verbatimThreeGramMatches,
    externalUrlLeaks,
    binaryAssetLeaks,
    checkedFiles: files.length,
    checkedSourceWords: sourceWordSet.size,
  };
}
