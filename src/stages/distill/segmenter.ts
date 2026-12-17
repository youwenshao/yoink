import { PNG } from 'pngjs';
import type { ComputedNode } from '../../types/ir.js';
import type { BandRole, Blueprint, ComponentInstance, PageBand } from '../../types/distill.js';

interface VisualBand {
  y0: number;
  y1: number;
  meanRgb: [number, number, number];
}

function analyzeScreenshotHorizontalBands(pngBase64: string, pageWidth: number, pageHeight: number): VisualBand[] {
  if (!pngBase64) {
    return [{ y0: 0, y1: pageHeight, meanRgb: [255, 255, 255] }];
  }

  try {
    const buf = Buffer.from(pngBase64, 'base64');
    const png = PNG.sync.read(buf);
    const { width, height, data } = png;

    // Sample row mean RGB and row variance
    const rowMeans: Array<[number, number, number]> = [];
    const rowVars: number[] = [];

    const xStep = Math.max(1, Math.floor(width / 120));
    for (let y = 0; y < height; y++) {
      let sr = 0, sg = 0, sb = 0, count = 0;
      for (let x = 0; x < width; x += xStep) {
        const idx = (y * width + x) * 4;
        sr += data[idx];
        sg += data[idx + 1];
        sb += data[idx + 2];
        count++;
      }
      const mr = sr / count;
      const mg = sg / count;
      const mb = sb / count;
      rowMeans.push([mr, mg, mb]);

      let varSum = 0;
      for (let x = 0; x < width; x += xStep) {
        const idx = (y * width + x) * 4;
        const dr = data[idx] - mr;
        const dg = data[idx + 1] - mg;
        const db = data[idx + 2] - mb;
        varSum += dr * dr + dg * dg + db * db;
      }
      rowVars.push(varSum / count);
    }

    // Detect background-step transitions and wide uniform whitespace gutters
    const boundaries: number[] = [0];
    let lastBoundary = 0;
    let gutterStart = -1;

    for (let y = 1; y < height; y++) {
      const prev = rowMeans[y - 1];
      const curr = rowMeans[y];
      const colorStep = Math.abs(curr[0] - prev[0]) + Math.abs(curr[1] - prev[1]) + Math.abs(curr[2] - prev[2]);
      const isFlatRow = rowVars[y] < 12;

      if (colorStep > 18 && y - lastBoundary >= 48) {
        boundaries.push(y);
        lastBoundary = y;
        gutterStart = -1;
        continue;
      }

      if (isFlatRow) {
        if (gutterStart === -1) gutterStart = y;
      } else {
        if (gutterStart !== -1 && y - gutterStart >= 36 && gutterStart - lastBoundary >= 48) {
          const mid = Math.round((gutterStart + y) / 2);
          boundaries.push(mid);
          lastBoundary = mid;
        }
        gutterStart = -1;
      }
    }
    if (height - boundaries[boundaries.length - 1] >= 32) {
      boundaries.push(height);
    } else {
      boundaries[boundaries.length - 1] = height;
    }

    const scaleY = pageHeight / Math.max(1, height);
    const bands: VisualBand[] = [];
    for (let i = 0; i < boundaries.length - 1; i++) {
      const y0Px = boundaries[i];
      const y1Px = boundaries[i + 1];
      const midRow = rowMeans[Math.min(height - 1, Math.floor((y0Px + y1Px) / 2))];
      bands.push({
        y0: Math.round(y0Px * scaleY),
        y1: Math.round(y1Px * scaleY),
        meanRgb: [Math.round(midRow[0]), Math.round(midRow[1]), Math.round(midRow[2])],
      });
    }
    return bands.length > 0 ? bands : [{ y0: 0, y1: pageHeight, meanRgb: [255, 255, 255] }];
  } catch {
    return [{ y0: 0, y1: pageHeight, meanRgb: [255, 255, 255] }];
  }
}

function collectCandidateDomSections(root: ComputedNode, pageWidth: number): ComputedNode[] {
  const candidates: ComputedNode[] = [];
  const LANDMARK_TAGS = new Set(['header', 'nav', 'section', 'article', 'main', 'footer', 'aside']);

  function unwrapSingleContainer(node: ComputedNode): ComputedNode[] {
    const visibleChildren = node.children.filter((c) => c.isVisible && c.rect.height > 12);
    if (visibleChildren.length === 0) return [node];

    // If node is body or main/wrapper div spanning most of page with multiple vertical blocks, descend
    const isWrapper =
      node.tag === 'body' ||
      node.tag === 'main' ||
      (node.tag === 'div' &&
        visibleChildren.length >= 2 &&
        visibleChildren.every((c) => c.rect.height >= 24) &&
        node.rect.width >= pageWidth * 0.65);

    if (isWrapper) {
      const out: ComputedNode[] = [];
      for (const child of visibleChildren) {
        if (child.tag === 'main' || (child.tag === 'div' && child.semanticHints.includes('container') && child.children.length > 1)) {
          out.push(...unwrapSingleContainer(child));
        } else {
          out.push(child);
        }
      }
      return out;
    }
    return [node];
  }

  for (const child of unwrapSingleContainer(root)) {
    if (!child.isVisible || child.rect.height < 16 || child.rect.width < 100) continue;
    if (LANDMARK_TAGS.has(child.tag) || child.rect.height >= 40) {
      candidates.push(child);
    }
  }

  return candidates.sort((a, b) => a.rect.y - b.rect.y);
}

function hasCanvasDescendant(node: ComputedNode): boolean {
  if (node.canvasId) return true;
  return node.children.some(hasCanvasDescendant);
}

function detectGridColumns(node: ComputedNode): { layoutKind: PageBand['layoutKind']; columnCount: number } {
  if (hasCanvasDescendant(node) && node.rect.height >= 120) {
    // Check if the node itself or immediate child is a canvas-focused band
    const hasHeading = /h1|h2|h3/.test(collectTags(node).join(','));
    if (!hasHeading || node.semanticHints.includes('canvas') || node.semanticHints.includes('shader')) {
      return { layoutKind: 'canvas', columnCount: 1 };
    }
  }

  const checkContainer = (n: ComputedNode): { layoutKind: PageBand['layoutKind']; columnCount: number } | null => {
    const disp = n.styles.display;
    if (disp.includes('grid')) {
      const cols = n.styles.gridTemplateColumns
        .split(/\s+/)
        .filter((t) => t && t !== 'none').length;
      if (cols >= 2) return { layoutKind: cols === 2 ? 'split' : 'grid', columnCount: cols };
    }
    if (disp.includes('flex') && n.styles.flexDirection.startsWith('row') && n.children.length >= 2) {
      const visible = n.children.filter((c) => c.isVisible && c.rect.width > 20);
      if (visible.length >= 2) {
        return {
          layoutKind: n.tag === 'header' || n.tag === 'nav' ? 'nav-bar' : visible.length === 2 ? 'split' : 'grid',
          columnCount: visible.length,
        };
      }
    }
    return null;
  };

  const selfLayout = checkContainer(node);
  if (selfLayout) return selfLayout;

  for (const child of node.children) {
    const childLayout = checkContainer(child);
    if (childLayout) return childLayout;
  }

  return { layoutKind: 'stack', columnCount: 1 };
}

function collectTags(node: ComputedNode): string[] {
  const tags = [node.tag];
  for (const c of node.children) tags.push(...collectTags(c));
  return tags;
}

function classifyBandRole(
  node: ComputedNode,
  index: number,
  total: number,
  layoutKind: PageBand['layoutKind'],
  columnCount: number,
): BandRole {
  const hints = new Set(node.semanticHints);
  const textLower = node.textContent.toLowerCase();

  if (node.tag === 'header' || node.tag === 'nav' || hints.has('header') || hints.has('navbar')) {
    return 'header';
  }
  if (node.tag === 'footer' || hints.has('footer') || (index === total - 1 && node.rect.height < 420 && textLower.includes('copyright'))) {
    return 'footer';
  }
  if (hasCanvasDescendant(node) && (hints.has('canvas') || hints.has('shader') || layoutKind === 'canvas')) {
    return 'canvas-showcase';
  }
  if (hints.has('pricing') || hints.has('tier') || textLower.includes('/mo') || textLower.includes('pricing')) {
    return 'pricing';
  }
  if (hints.has('hero') || (index <= 1 && node.rect.y < 320 && collectTags(node).includes('h1'))) {
    return 'hero';
  }
  if (hints.has('testimonials') || hints.has('quote')) {
    return 'testimonials';
  }
  if (hints.has('cta')) {
    return 'cta';
  }
  if (layoutKind === 'grid' && columnCount >= 3) {
    return 'feature-grid';
  }
  if (layoutKind === 'split' && columnCount === 2) {
    return 'split-content';
  }
  return 'section';
}

function renderBlueprintSvg(width: number, height: number, bands: PageBand[]): string {
  const colors: Record<BandRole, string> = {
    header: '#3b82f6',
    hero: '#8b5cf6',
    'feature-grid': '#10b981',
    'split-content': '#06b6d4',
    pricing: '#f59e0b',
    testimonials: '#ec4899',
    cta: '#ef4444',
    'canvas-showcase': '#6366f1',
    footer: '#64748b',
    section: '#94a3b8',
  };

  const rects = bands
    .map((b) => {
      const stroke = colors[b.role] || '#64748b';
      const label = `${b.index + 1}. ${b.role} (${b.layoutKind}${b.columnCount > 1 ? ` x${b.columnCount}` : ''})`;
      return `<g>
  <rect x="${Math.round(b.rect.x) + 4}" y="${Math.round(b.rect.y) + 2}" width="${Math.max(40, Math.round(b.rect.width) - 8)}" height="${Math.max(20, Math.round(b.rect.height) - 4)}" fill="${stroke}" fill-opacity="0.08" stroke="${stroke}" stroke-width="2" rx="6" />
  <rect x="${Math.round(b.rect.x) + 12}" y="${Math.round(b.rect.y) + 10}" width="${Math.min(280, label.length * 8 + 16)}" height="24" fill="${stroke}" rx="4" />
  <text x="${Math.round(b.rect.x) + 20}" y="${Math.round(b.rect.y) + 26}" fill="#ffffff" font-family="system-ui, sans-serif" font-size="12" font-weight="600">${escapeXml(label)}</text>
</g>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.max(100, width)} ${Math.max(100, height)}" width="${width}" height="${height}">
  <rect x="0" y="0" width="${width}" height="${height}" fill="#f8fafc" />
  ${rects}
</svg>`;
}

function escapeXml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function segmentPageMultimodal(
  url: string,
  pathname: string,
  root: ComputedNode,
  pngBase64: string,
  viewportWidth: number,
  pageHeight: number,
  instances: ComponentInstance[],
): Blueprint {
  const visualBands = analyzeScreenshotHorizontalBands(pngBase64, viewportWidth, pageHeight);
  const domSections = collectCandidateDomSections(root, viewportWidth);

  const bands: PageBand[] = [];
  const total = domSections.length;

  domSections.forEach((section, idx) => {
    const domY0 = Math.round(section.rect.y);
    const domY1 = Math.round(section.rect.y + section.rect.height);

    // Find visual band with maximum vertical overlap to cross-validate DOM boundary
    let bestVisual = visualBands[0] ?? { y0: domY0, y1: domY1, meanRgb: [255, 255, 255] };
    let bestOverlap = -1;
    for (const vb of visualBands) {
      const overlap = Math.max(0, Math.min(domY1, vb.y1) - Math.max(domY0, vb.y0));
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        bestVisual = vb;
      }
    }

    const unionLen = Math.max(1, Math.max(domY1, bestVisual.y1) - Math.min(domY0, bestVisual.y0));
    const agreement = Math.round((Math.max(0, bestOverlap) / unionLen) * 1000) / 1000;

    // Multimodal correction: use DOM vertical span when well-defined, nudged toward visual gutter if close (<= 16px)
    const correctedY0 = Math.abs(domY0 - bestVisual.y0) <= 16 ? Math.round((domY0 + bestVisual.y0) / 2) : domY0;
    const correctedY1 = Math.abs(domY1 - bestVisual.y1) <= 16 ? Math.round((domY1 + bestVisual.y1) / 2) : domY1;

    const { layoutKind, columnCount } = detectGridColumns(section);
    const role = classifyBandRole(section, idx, total, layoutKind, columnCount);

    // Link component instances inside this band
    const matchingInstances = instances
      .filter((inst) => inst.rect.y >= domY0 - 8 && inst.rect.y + inst.rect.height <= domY1 + 8)
      .map((inst) => inst.id);

    bands.push({
      id: `band-${idx + 1}`,
      index: idx,
      role,
      rect: {
        x: Math.round(section.rect.x),
        y: correctedY0,
        width: Math.round(section.rect.width),
        height: Math.max(16, correctedY1 - correctedY0),
      },
      domRootNodeIds: [section.id],
      visualBoundaryY: [bestVisual.y0, bestVisual.y1],
      domBoundaryY: [domY0, domY1],
      agreementScore: agreement,
      layoutKind,
      columnCount,
      componentInstanceIds: matchingInstances,
      hasCanvas: hasCanvasDescendant(section),
    });
  });

  const multimodalAgreement =
    bands.length > 0
      ? Math.round((bands.reduce((acc, b) => acc + b.agreementScore, 0) / bands.length) * 1000) / 1000
      : 1;

  return {
    url,
    pathname,
    viewportWidth,
    pageHeight,
    bands,
    annotatedSvg: renderBlueprintSvg(viewportWidth, pageHeight, bands),
    multimodalAgreement,
  };
}
