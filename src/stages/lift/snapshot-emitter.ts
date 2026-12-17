import type {
  AssetManifest,
  BreakpointCapture,
  CanvasCapture,
  ComputedNode,
  ComputedStyleSnapshot,
  PseudoStyle,
  StateDelta,
} from '../../types/ir.js';
import type { CalibrationPatchMap, SnapshotRenderOutput } from '../../types/lift.js';
import type { DesignTokenSystem } from '../../types/tokens.js';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveBackgroundImage(bgImg: string, node: ComputedNode, assets: AssetManifest): string {
  if (!bgImg || bgImg === 'none') return '';
  if (node.backgroundAssetHash && assets[node.backgroundAssetHash]) {
    return `url("${assets[node.backgroundAssetHash].dataUri}")`;
  }
  // Keep pure CSS gradients intact; strip any un-inlined external http url() to guarantee hermeticity
  if (/url\(/i.test(bgImg)) {
    return bgImg.replace(/url\(\s*['"]?https?:\/\/[^'")]+['"]?\s*\)/gi, 'none');
  }
  return bgImg;
}

function buildNodeCssDeclarations(
  node: ComputedNode,
  assets: AssetManifest,
  bpName: string,
  patches?: CalibrationPatchMap,
): Record<string, string> {
  const s: ComputedStyleSnapshot = node.styles;
  const decls: Record<string, string> = {};

  decls['display'] = s.display;
  decls['position'] = s.position;
  decls['box-sizing'] = s.boxSizing || 'border-box';
  if (s.visibility !== 'visible') decls['visibility'] = s.visibility;
  if (s.opacity !== '1') decls['opacity'] = s.opacity;
  if (s.overflowX !== 'visible') decls['overflow-x'] = s.overflowX;
  if (s.overflowY !== 'visible') decls['overflow-y'] = s.overflowY;
  if (s.zIndex !== 'auto') decls['z-index'] = s.zIndex;

  if (node.tag === 'body') {
    decls['box-sizing'] = 'border-box';
    decls['width'] = '100%';
    decls['min-height'] = `${Math.round(node.rect.height)}px`;
  } else if (s.display !== 'inline') {
    if (s.width && s.width !== 'auto') decls['width'] = s.width;
    if (s.height && s.height !== 'auto') decls['height'] = s.height;
    if (s.minWidth && s.minWidth !== '0px' && s.minWidth !== 'auto') decls['min-width'] = s.minWidth;
    if (s.maxWidth && s.maxWidth !== 'none') decls['max-width'] = s.maxWidth;
    if (s.minHeight && s.minHeight !== '0px' && s.minHeight !== 'auto') decls['min-height'] = s.minHeight;
    if (s.maxHeight && s.maxHeight !== 'none') decls['max-height'] = s.maxHeight;
  }

  if (s.position !== 'static') {
    if (s.top !== 'auto') decls['top'] = s.top;
    if (s.right !== 'auto') decls['right'] = s.right;
    if (s.bottom !== 'auto') decls['bottom'] = s.bottom;
    if (s.left !== 'auto') decls['left'] = s.left;
  }

  // Margins & Padding
  decls['margin'] = `${s.marginTop} ${s.marginRight} ${s.marginBottom} ${s.marginLeft}`;
  decls['padding'] = `${s.paddingTop} ${s.paddingRight} ${s.paddingBottom} ${s.paddingLeft}`;

  // Flex / Grid container & item properties
  if (s.display.includes('flex')) {
    decls['flex-direction'] = s.flexDirection;
    decls['flex-wrap'] = s.flexWrap;
    decls['justify-content'] = s.justifyContent;
    decls['align-items'] = s.alignItems;
    decls['align-content'] = s.alignContent;
  }
  if (s.display.includes('grid')) {
    if (s.gridTemplateColumns !== 'none') decls['grid-template-columns'] = s.gridTemplateColumns;
    if (s.gridTemplateRows !== 'none') decls['grid-template-rows'] = s.gridTemplateRows;
    if (s.gridAutoFlow !== 'row') decls['grid-auto-flow'] = s.gridAutoFlow;
  }
  if (s.rowGap !== 'normal' && s.rowGap !== '0px') decls['row-gap'] = s.rowGap;
  if (s.columnGap !== 'normal' && s.columnGap !== '0px') decls['column-gap'] = s.columnGap;
  if (s.alignSelf !== 'auto') decls['align-self'] = s.alignSelf;
  if (s.flexGrow !== '0') decls['flex-grow'] = s.flexGrow;
  if (s.flexShrink !== '1') decls['flex-shrink'] = s.flexShrink;
  if (s.flexBasis !== 'auto') decls['flex-basis'] = s.flexBasis;
  if (s.gridColumnStart !== 'auto') decls['grid-column-start'] = s.gridColumnStart;
  if (s.gridColumnEnd !== 'auto') decls['grid-column-end'] = s.gridColumnEnd;
  if (s.gridRowStart !== 'auto') decls['grid-row-start'] = s.gridRowStart;
  if (s.gridRowEnd !== 'auto') decls['grid-row-end'] = s.gridRowEnd;

  // Typography
  decls['font-family'] = s.fontFamily;
  decls['font-size'] = s.fontSize;
  decls['font-weight'] = s.fontWeight;
  if (s.fontStyle !== 'normal') decls['font-style'] = s.fontStyle;
  decls['line-height'] = s.lineHeight;
  if (s.letterSpacing !== 'normal') decls['letter-spacing'] = s.letterSpacing;
  decls['text-align'] = s.textAlign;
  if (s.textTransform !== 'none') decls['text-transform'] = s.textTransform;
  if (s.textDecorationLine !== 'none') decls['text-decoration'] = s.textDecorationLine;
  if (s.whiteSpace !== 'normal') decls['white-space'] = s.whiteSpace;
  if (s.wordBreak !== 'normal') decls['word-break'] = s.wordBreak;
  decls['color'] = s.color;

  // Background
  if (s.backgroundColor && s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent') {
    decls['background-color'] = s.backgroundColor;
  }
  const bgImg = resolveBackgroundImage(s.backgroundImage, node, assets);
  if (bgImg && bgImg !== 'none') {
    decls['background-image'] = bgImg;
    if (s.backgroundSize !== 'auto') decls['background-size'] = s.backgroundSize;
    if (s.backgroundPosition !== '0% 0%') decls['background-position'] = s.backgroundPosition;
    if (s.backgroundRepeat !== 'repeat') decls['background-repeat'] = s.backgroundRepeat;
  }

  // Borders & Radii
  for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
    const lower = side.toLowerCase();
    const w = s[`border${side}Width`];
    const st = s[`border${side}Style`];
    const col = s[`border${side}Color`];
    if (st && st !== 'none' && w !== '0px') {
      decls[`border-${lower}`] = `${w} ${st} ${col}`;
    }
  }
  if (
    s.borderTopLeftRadius !== '0px' ||
    s.borderTopRightRadius !== '0px' ||
    s.borderBottomRightRadius !== '0px' ||
    s.borderBottomLeftRadius !== '0px'
  ) {
    decls['border-radius'] = `${s.borderTopLeftRadius} ${s.borderTopRightRadius} ${s.borderBottomRightRadius} ${s.borderBottomLeftRadius}`;
  }

  // Effects
  if (s.boxShadow && s.boxShadow !== 'none') decls['box-shadow'] = s.boxShadow;
  if (s.textShadow && s.textShadow !== 'none') decls['text-shadow'] = s.textShadow;
  if (s.transform && s.transform !== 'none') {
    decls['transform'] = s.transform;
    decls['transform-origin'] = s.transformOrigin;
  }
  if (s.filter && s.filter !== 'none') decls['filter'] = s.filter;
  if (s.backdropFilter && s.backdropFilter !== 'none') decls['backdrop-filter'] = s.backdropFilter;
  if (s.objectFit && s.objectFit !== 'fill') decls['object-fit'] = s.objectFit;
  if (s.cursor && s.cursor !== 'auto') decls['cursor'] = s.cursor;

  // Apply calibration overrides for this breakpoint & node
  const nodePatch = patches?.[bpName]?.[node.id];
  if (nodePatch) {
    for (const [k, v] of Object.entries(nodePatch.cssDeclarations)) {
      decls[k] = v;
    }
  }

  return decls;
}

function formatCssRule(selector: string, decls: Record<string, string>, indent = ''): string {
  const entries = Object.entries(decls);
  if (entries.length === 0) return '';
  const body = entries.map(([k, v]) => `${indent}  ${k}: ${v};`).join('\n');
  return `${indent}${selector} {\n${body}\n${indent}}`;
}

function formatPseudoRule(
  nodeId: string,
  pseudo: '::before' | '::after',
  ps: PseudoStyle | null | undefined,
): string {
  if (!ps || !ps.content || ps.content === 'none') return '';
  const decls: Record<string, string> = {
    content: ps.content,
    display: ps.display,
    position: ps.position,
  };
  if (ps.width !== 'auto') decls.width = ps.width;
  if (ps.height !== 'auto') decls.height = ps.height;
  if (ps.backgroundColor && ps.backgroundColor !== 'rgba(0, 0, 0, 0)') {
    decls['background-color'] = ps.backgroundColor;
  }
  if (ps.backgroundImage && ps.backgroundImage !== 'none' && !/https?:\/\//i.test(ps.backgroundImage)) {
    decls['background-image'] = ps.backgroundImage;
  }
  if (ps.borderRadius !== '0px') decls['border-radius'] = ps.borderRadius;
  if (ps.boxShadow !== 'none') decls['box-shadow'] = ps.boxShadow;
  if (ps.top !== 'auto') decls.top = ps.top;
  if (ps.left !== 'auto') decls.left = ps.left;
  if (ps.right !== 'auto') decls.right = ps.right;
  if (ps.bottom !== 'auto') decls.bottom = ps.bottom;
  return formatCssRule(`.yk-${nodeId}${pseudo}`, decls);
}

function camelToKebab(prop: string): string {
  return prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function collectNodesMap(node: ComputedNode, out = new Map<string, ComputedNode>()): Map<string, ComputedNode> {
  out.set(node.id, node);
  for (const c of node.children) collectNodesMap(c, out);
  return out;
}

const VOID_TAGS = new Set(['img', 'input', 'br', 'hr', 'meta', 'link', 'source', 'wbr']);
const SAFE_SEMANTIC_TAGS = new Set([
  'body', 'header', 'nav', 'main', 'section', 'article', 'aside', 'footer',
  'div', 'span', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'a', 'button', 'label', 'input', 'textarea', 'select',
  'strong', 'em', 'code', 'pre', 'blockquote', 'figure', 'figcaption', 'img', 'hr', 'br',
]);

function renderCleanHtmlNode(
  node: ComputedNode,
  assets: AssetManifest,
  canvasByNodeId: Map<string, CanvasCapture>,
  indent = '  ',
): string {
  const cls = `yk-${node.id}`;
  const attrs = `data-yoink-id="${escapeHtml(node.id)}" class="${cls}"`;

  // Honest regenerated canvas snapshot figure (no <canvas> script fabrication)
  if (node.tag === 'canvas' || node.canvasId) {
    const canvas = canvasByNodeId.get(node.id);
    const frameUri =
      (canvas?.frameAssetHashes?.[0] && assets[canvas.frameAssetHashes[0]]?.dataUri) ||
      canvas?.frames?.[0]?.dataUrl ||
      '';
    if (frameUri) {
      return `${indent}<figure ${attrs} style="margin:0;overflow:hidden;"><img src="${escapeHtml(frameUri)}" alt="Sampled canvas frame" style="width:100%;height:100%;display:block;" /></figure>`;
    }
    return `${indent}<figure ${attrs}></figure>`;
  }

  // Sanitized inline SVG
  if (node.tag === 'svg' && node.svgMarkup) {
    // Inject data-yoink-id & class cleanly onto the regenerated SVG root tag
    const patchedSvg = node.svgMarkup.replace(
      /^<svg\b([^>]*)>/i,
      `<svg data-yoink-id="${escapeHtml(node.id)}" class="${cls}"$1>`,
    );
    return `${indent}${patchedSvg}`;
  }

  // Hermetic inlined <img> from content-addressed AssetManifest
  if (node.tag === 'img') {
    const assetUri =
      (node.imgAssetHash && assets[node.imgAssetHash]?.dataUri) ||
      (node.imgSrc?.startsWith('data:') ? node.imgSrc : '');
    const altAttr = node.imgAlt ? ` alt="${escapeHtml(node.imgAlt)}"` : ' alt=""';
    return `${indent}<img ${attrs}${assetUri ? ` src="${escapeHtml(assetUri)}"` : ''}${altAttr} />`;
  }

  const tag = SAFE_SEMANTIC_TAGS.has(node.tag) ? node.tag : 'div';
  if (VOID_TAGS.has(tag)) {
    return `${indent}<${tag} ${attrs} />`;
  }

  const extraAttrs: string[] = [];
  if (tag === 'a') extraAttrs.push('href="#stub"');
  if (tag === 'button') extraAttrs.push('type="button"');
  if (tag === 'input' && node.type) extraAttrs.push(`type="${escapeHtml(node.type)}"`);
  if (node.placeholder) extraAttrs.push(`placeholder="${escapeHtml(node.placeholder)}"`);
  const fullAttrs = extraAttrs.length > 0 ? `${attrs} ${extraAttrs.join(' ')}` : attrs;

  if (node.children.length === 0) {
    return `${indent}<${tag} ${fullAttrs}>${escapeHtml(node.directText)}</${tag}>`;
  }

  const innerParts: string[] = [];
  if (node.directText) {
    innerParts.push(`${indent}  ${escapeHtml(node.directText)}`);
  }
  for (const child of node.children) {
    innerParts.push(renderCleanHtmlNode(child, assets, canvasByNodeId, indent + '  '));
  }

  return `${indent}<${tag} ${fullAttrs}>\n${innerParts.join('\n')}\n${indent}</${tag}>`;
}

/**
 * Emits a 100% regenerated clean HTML+CSS internal verification snapshot directly from
 * the distilled IR (ComputedNode trees, DesignTokenSystem, AssetManifest, StateDeltas,
 * CanvasCaptures, and CalibrationPatchMap). Zero source markup, stylesheets, or scripts are lifted.
 */
export function emitInternalSnapshot(
  breakpoints: Record<string, BreakpointCapture>,
  tokens: DesignTokenSystem,
  assets: AssetManifest,
  calibrationPatches?: CalibrationPatchMap,
): SnapshotRenderOutput {
  const bpKeys = Object.keys(breakpoints);
  const desktopKey = breakpoints.desktop ? 'desktop' : bpKeys[0];
  const desktopBp = breakpoints[desktopKey];

  const cssBlocks: string[] = [];

  // 1. Inlined @font-face declarations from content-addressed AssetManifest
  for (const asset of Object.values(assets)) {
    if (asset.kind === 'font' && asset.fontFamily) {
      cssBlocks.push(`@font-face {
  font-family: "${asset.fontFamily}";
  src: url("${asset.dataUri}");
  font-weight: ${asset.fontWeight || 'normal'};
  font-style: ${asset.fontStyle || 'normal'};
  font-display: swap;
}`);
    }
  }

  // 2. Clean CSS reset + design token variables
  const tokenVars = tokens.palette.tokens.map((c) => `  ${c.cssVar}: ${c.hex};`).join('\n');
  cssBlocks.push(`:root {\n${tokenVars}\n}`);
  cssBlocks.push(`html, body {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}
*, *::before, *::after {
  box-sizing: border-box;
}`);

  // 3. Base (desktop) node rules + pseudos
  const desktopMap = collectNodesMap(desktopBp.root);
  const baseDeclsById = new Map<string, Record<string, string>>();

  for (const [id, node] of desktopMap.entries()) {
    const decls = buildNodeCssDeclarations(node, assets, desktopKey, calibrationPatches);
    baseDeclsById.set(id, decls);
    const rule = formatCssRule(`.yk-${id}`, decls);
    if (rule) cssBlocks.push(rule);

    const beforeRule = formatPseudoRule(id, '::before', node.pseudoBefore);
    if (beforeRule) cssBlocks.push(beforeRule);
    const afterRule = formatPseudoRule(id, '::after', node.pseudoAfter);
    if (afterRule) cssBlocks.push(afterRule);
  }

  // 4. Interaction state deltas (:hover, :focus, :active)
  for (const delta of desktopBp.stateDeltas) {
    if (delta.pseudoState === 'expanded') continue;
    const stateDecls: Record<string, string> = {};
    for (const [prop, change] of Object.entries(delta.changes)) {
      if (change.after && !/https?:\/\//i.test(change.after)) {
        stateDecls[camelToKebab(prop)] = change.after;
      }
    }
    const rule = formatCssRule(`.yk-${delta.nodeId}:${delta.pseudoState}`, stateDecls);
    if (rule) cssBlocks.push(rule);
  }

  // 5. Responsive @media rules for smaller breakpoints (tablet, mobile, etc.)
  const responsiveBps = Object.entries(breakpoints)
    .filter(([k]) => k !== desktopKey)
    .sort((a, b) => b[1].breakpoint.width - a[1].breakpoint.width);

  for (const [bpName, bpCapture] of responsiveBps) {
    const maxW = bpCapture.breakpoint.width + 64;
    const bpMap = collectNodesMap(bpCapture.root);
    const mediaRules: string[] = [];

    for (const [id, node] of bpMap.entries()) {
      const targetDecls = buildNodeCssDeclarations(node, assets, bpName, calibrationPatches);
      const baseDecls = baseDeclsById.get(id);
      if (!baseDecls) {
        const fullRule = formatCssRule(`.yk-${id}`, targetDecls, '  ');
        if (fullRule) mediaRules.push(fullRule);
        continue;
      }

      const diffDecls: Record<string, string> = {};
      for (const [k, v] of Object.entries(targetDecls)) {
        if (baseDecls[k] !== v) {
          diffDecls[k] = v;
        }
      }
      // Explicitly emit calibration patches for this breakpoint even if base matched
      const patch = calibrationPatches?.[bpName]?.[id];
      if (patch) {
        for (const [k, v] of Object.entries(patch.cssDeclarations)) {
          diffDecls[k] = v;
        }
      }
      const rule = formatCssRule(`.yk-${id}`, diffDecls, '  ');
      if (rule) mediaRules.push(rule);
    }

    if (mediaRules.length > 0) {
      cssBlocks.push(`@media (max-width: ${maxW}px) {\n${mediaRules.join('\n')}\n}`);
    }
  }

  // 6. Regenerated clean HTML body
  const canvasByNodeId = new Map<string, CanvasCapture>();
  for (const c of desktopBp.canvases) {
    canvasByNodeId.set(c.nodeId, c);
  }
  const bodyHtml = renderCleanHtmlNode(desktopBp.root, assets, canvasByNodeId, '');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Yoink Hermetic Verification Snapshot</title>
  <style>
${cssBlocks.join('\n\n')}
  </style>
</head>
${bodyHtml}
</html>
`;

  return {
    html,
    breakpointsApplied: bpKeys,
    nodeCount: desktopMap.size,
    regeneratedFromIR: true,
  };
}
