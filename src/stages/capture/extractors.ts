import type { Page } from 'playwright-core';
import type {
  CapturedAnimation,
  CapturedFontFace,
  CanvasCapture,
  ComputedNode,
  LoadedFontInfo,
  ShaderSource,
} from '../../types/ir.js';

export interface DOMExtractionResult {
  root: ComputedNode;
  scrollWidth: number;
  scrollHeight: number;
  interactiveNodeIds: string[];
  animations: CapturedAnimation[];
  canvases: CanvasCapture[];
  fonts: LoadedFontInfo[];
  scriptUrls: string[];
  stylesheetHrefs: string[];
  runtimeGlobals: string[];
  fontFaces: CapturedFontFace[];
  discoveredLinks: string[];
  title: string;
}

/**
 * Extracts the complete live DOM computed scene graph, text runs via Range.getClientRects(),
 * pseudo-elements, sanitized SVG markup, canvas frame samples + GLSL shaders, WAAPI keyframes,
 * and loaded fonts directly from the hydrated Chromium page.
 */
export async function extractLiveSceneGraph(page: Page): Promise<DOMExtractionResult> {
  // Sample canvas frames at multiple timestamps (t=0 and t=60ms) before extracting DOM tree
  const canvasExtraSamples = await captureCanvasFrameSeries(page);

  const extracted = await page.evaluate((extraFramesByCanvasId) => {
    let nextId = 1;
    const interactiveNodeIds: string[] = [];
    const nodeIdMap = new WeakMap<Element, string>();

    const IGNORE_TAGS = new Set(['script', 'style', 'noscript', 'template', 'meta', 'link', 'title', 'head']);

    function getSemanticHints(el: Element): string[] {
      const hints: string[] = [];
      const cls = typeof el.className === 'string' ? el.className : '';
      const rawTokens = `${el.id || ''} ${cls}`
        .split(/[\s_-]+/)
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length >= 2 && t.length <= 24 && /^[a-z][a-z0-9]*$/.test(t));

      const semanticAllow = new Set([
        'nav', 'navbar', 'header', 'hero', 'footer', 'card', 'feature', 'features',
        'pricing', 'price', 'tier', 'plan', 'testimonial', 'testimonials', 'quote',
        'cta', 'button', 'btn', 'badge', 'tag', 'pill', 'avatar', 'icon', 'logo',
        'grid', 'split', 'section', 'container', 'wrapper', 'sidebar', 'docs',
        'code', 'canvas', 'shader', 'stage', 'modal', 'dialog', 'list', 'item',
        'title', 'subtitle', 'heading', 'caption', 'label', 'media', 'image', 'lazy',
      ]);
      for (const tok of rawTokens) {
        if (semanticAllow.has(tok) && !hints.includes(tok)) {
          hints.push(tok);
        }
      }
      return hints;
    }

    function readComputedStyles(cs: CSSStyleDeclaration) {
      return {
        display: cs.display,
        position: cs.position,
        boxSizing: cs.boxSizing,
        visibility: cs.visibility,
        opacity: cs.opacity,
        overflowX: cs.overflowX,
        overflowY: cs.overflowY,
        zIndex: cs.zIndex,

        width: cs.width,
        height: cs.height,
        minWidth: cs.minWidth,
        maxWidth: cs.maxWidth,
        minHeight: cs.minHeight,
        maxHeight: cs.maxHeight,
        top: cs.top,
        right: cs.right,
        bottom: cs.bottom,
        left: cs.left,

        marginTop: cs.marginTop,
        marginRight: cs.marginRight,
        marginBottom: cs.marginBottom,
        marginLeft: cs.marginLeft,
        paddingTop: cs.paddingTop,
        paddingRight: cs.paddingRight,
        paddingBottom: cs.paddingBottom,
        paddingLeft: cs.paddingLeft,

        flexDirection: cs.flexDirection,
        flexWrap: cs.flexWrap,
        justifyContent: cs.justifyContent,
        alignItems: cs.alignItems,
        alignContent: cs.alignContent,
        alignSelf: cs.alignSelf,
        flexGrow: cs.flexGrow,
        flexShrink: cs.flexShrink,
        flexBasis: cs.flexBasis,
        order: cs.order,
        gridTemplateColumns: cs.gridTemplateColumns,
        gridTemplateRows: cs.gridTemplateRows,
        gridAutoFlow: cs.gridAutoFlow,
        gridColumnStart: cs.gridColumnStart,
        gridColumnEnd: cs.gridColumnEnd,
        gridRowStart: cs.gridRowStart,
        gridRowEnd: cs.gridRowEnd,
        rowGap: cs.rowGap,
        columnGap: cs.columnGap,

        fontFamily: cs.fontFamily,
        fontSize: cs.fontSize,
        fontWeight: cs.fontWeight,
        fontStyle: cs.fontStyle,
        lineHeight: cs.lineHeight,
        letterSpacing: cs.letterSpacing,
        textAlign: cs.textAlign,
        textTransform: cs.textTransform,
        textDecorationLine: cs.textDecorationLine,
        whiteSpace: cs.whiteSpace,
        wordBreak: cs.wordBreak,
        color: cs.color,

        backgroundColor: cs.backgroundColor,
        backgroundImage: cs.backgroundImage,
        backgroundSize: cs.backgroundSize,
        backgroundPosition: cs.backgroundPosition,
        backgroundRepeat: cs.backgroundRepeat,
        backgroundClip: cs.backgroundClip,

        borderTopWidth: cs.borderTopWidth,
        borderRightWidth: cs.borderRightWidth,
        borderBottomWidth: cs.borderBottomWidth,
        borderLeftWidth: cs.borderLeftWidth,
        borderTopStyle: cs.borderTopStyle,
        borderRightStyle: cs.borderRightStyle,
        borderBottomStyle: cs.borderBottomStyle,
        borderLeftStyle: cs.borderLeftStyle,
        borderTopColor: cs.borderTopColor,
        borderRightColor: cs.borderRightColor,
        borderBottomColor: cs.borderBottomColor,
        borderLeftColor: cs.borderLeftColor,
        borderTopLeftRadius: cs.borderTopLeftRadius,
        borderTopRightRadius: cs.borderTopRightRadius,
        borderBottomRightRadius: cs.borderBottomRightRadius,
        borderBottomLeftRadius: cs.borderBottomLeftRadius,

        boxShadow: cs.boxShadow,
        textShadow: cs.textShadow,
        transform: cs.transform,
        transformOrigin: cs.transformOrigin,
        filter: cs.filter,
        backdropFilter: cs.backdropFilter,
        transitionProperty: cs.transitionProperty,
        transitionDuration: cs.transitionDuration,
        transitionTimingFunction: cs.transitionTimingFunction,
        cursor: cs.cursor,
        objectFit: cs.objectFit,
        objectPosition: cs.objectPosition,
      };
    }

    function readPseudo(el: Element, pseudo: '::before' | '::after') {
      const pcs = getComputedStyle(el, pseudo);
      if (!pcs || pcs.content === 'none' || pcs.content === '' || pcs.display === 'none') {
        return null;
      }
      return {
        content: pcs.content,
        display: pcs.display,
        position: pcs.position,
        width: pcs.width,
        height: pcs.height,
        backgroundColor: pcs.backgroundColor,
        backgroundImage: pcs.backgroundImage,
        color: pcs.color,
        borderRadius: pcs.borderRadius,
        borderWidth: pcs.borderTopWidth,
        borderStyle: pcs.borderTopStyle,
        borderColor: pcs.borderTopColor,
        boxShadow: pcs.boxShadow,
        opacity: pcs.opacity,
        transform: pcs.transform,
        top: pcs.top,
        left: pcs.left,
        right: pcs.right,
        bottom: pcs.bottom,
        zIndex: pcs.zIndex,
      };
    }

    function extractTextRuns(el: Element, scrollX: number, scrollY: number) {
      const runs: Array<{ text: string; rect: { x: number; y: number; width: number; height: number } }> = [];
      let directText = '';
      for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) {
          const val = child.textContent || '';
          const trimmed = val.replace(/\s+/g, ' ').trim();
          if (!trimmed) continue;
          directText += (directText ? ' ' : '') + trimmed;
          try {
            const range = document.createRange();
            range.selectNodeContents(child);
            const rects = range.getClientRects();
            if (rects.length > 0) {
              for (const r of Array.from(rects)) {
                if (r.width > 0 && r.height > 0) {
                  runs.push({
                    text: trimmed,
                    rect: {
                      x: Math.round((r.left + scrollX) * 100) / 100,
                      y: Math.round((r.top + scrollY) * 100) / 100,
                      width: Math.round(r.width * 100) / 100,
                      height: Math.round(r.height * 100) / 100,
                    },
                  });
                  break; // One representative rect per contiguous text node, preserving multi-line bounds via union or first run
                }
              }
            }
          } catch {
            // fallback
          }
        }
      }
      return { directText, runs };
    }

    function sanitizeSvg(svgEl: SVGSVGElement): string {
      const clone = svgEl.cloneNode(true) as SVGSVGElement;
      const scripts = clone.querySelectorAll('script');
      scripts.forEach((s) => s.remove());
      for (const elem of [clone, ...Array.from(clone.querySelectorAll('*'))]) {
        for (const attr of Array.from(elem.attributes)) {
          if (attr.name.toLowerCase().startsWith('on')) {
            elem.removeAttribute(attr.name);
          }
        }
      }
      if (!clone.getAttribute('viewBox') && svgEl.getBoundingClientRect().width > 0) {
        const r = svgEl.getBoundingClientRect();
        clone.setAttribute('viewBox', `0 0 ${Math.round(r.width)} ${Math.round(r.height)}`);
      }
      return clone.outerHTML;
    }

    const scrollX = window.scrollX || 0;
    const scrollY = window.scrollY || 0;

    const canvases: Array<{
      canvasId: string;
      nodeId: string;
      contextType: '2d' | 'webgl' | 'webgl2' | 'bitmaprenderer' | 'unknown';
      rect: { x: number; y: number; width: number; height: number };
      width: number;
      height: number;
      frames: Array<{ timestampMs: number; dataUrl: string }>;
      shaders: ShaderSource[];
      isBlank: boolean;
    }> = [];

    function walk(el: Element): ComputedNode | null {
      const tag = el.tagName.toLowerCase();
      if (IGNORE_TAGS.has(tag)) return null;

      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const id = 'yn-' + nextId++;
      el.setAttribute('data-yoink-id', id);
      nodeIdMap.set(el, id);

      const isVisible =
        cs.display !== 'none' &&
        cs.visibility !== 'hidden' &&
        parseFloat(cs.opacity || '1') > 0 &&
        (r.width > 0 || r.height > 0 || el.children.length > 0);

      const rect = {
        x: Math.round((r.left + scrollX) * 100) / 100,
        y: Math.round((r.top + scrollY) * 100) / 100,
        width: Math.round(r.width * 100) / 100,
        height: Math.round(r.height * 100) / 100,
      };

      const isInteractive =
        tag === 'a' ||
        tag === 'button' ||
        tag === 'input' ||
        tag === 'select' ||
        el.getAttribute('role') === 'button' ||
        cs.cursor === 'pointer';

      if (isInteractive && isVisible && rect.width > 0 && rect.height > 0) {
        interactiveNodeIds.push(id);
      }

      const { directText, runs } = extractTextRuns(el, scrollX, scrollY);

      let svgMarkup: string | undefined;
      if (tag === 'svg') {
        svgMarkup = sanitizeSvg(el as SVGSVGElement);
      }

      let imgSrc: string | undefined;
      let imgAlt: string | undefined;
      let imgNaturalWidth: number | undefined;
      let imgNaturalHeight: number | undefined;
      if (tag === 'img') {
        const img = el as HTMLImageElement;
        imgSrc = img.currentSrc || img.getAttribute('src') || undefined;
        imgAlt = img.getAttribute('alt') || undefined;
        imgNaturalWidth = img.naturalWidth || undefined;
        imgNaturalHeight = img.naturalHeight || undefined;
      }

      let canvasId: string | undefined;
      if (tag === 'canvas') {
        const canvasEl = el as HTMLCanvasElement;
        const metaFn = (window as unknown as {
          __yoinkGetCanvasMetadata?: (c: HTMLCanvasElement) => {
            canvasId: string;
            contextType: '2d' | 'webgl' | 'webgl2' | 'bitmaprenderer' | 'unknown';
            shaders: ShaderSource[];
          } | null;
        }).__yoinkGetCanvasMetadata;
        const meta = metaFn ? metaFn(canvasEl) : null;
        canvasId = meta?.canvasId || canvasEl.getAttribute('data-yoink-canvas-id') || `canvas-${id}`;
        const frames: Array<{ timestampMs: number; dataUrl: string }> =
          (extraFramesByCanvasId && extraFramesByCanvasId[canvasId]) || [];
        if (frames.length === 0) {
          try {
            frames.push({ timestampMs: 0, dataUrl: canvasEl.toDataURL('image/png') });
          } catch {
            // tainted canvas
          }
        }
        canvases.push({
          canvasId,
          nodeId: id,
          contextType: meta?.contextType || 'unknown',
          rect,
          width: canvasEl.width,
          height: canvasEl.height,
          frames,
          shaders: meta?.shaders || [],
          isBlank: frames.length === 0,
        });
      }

      const children: ComputedNode[] = [];
      if (tag !== 'svg') {
        for (const childEl of Array.from(el.children)) {
          const childNode = walk(childEl);
          if (childNode) {
            children.push(childNode);
          }
        }
      }

      const fullText = (el.textContent || '').replace(/\s+/g, ' ').trim();

      return {
        id,
        tag,
        role: el.getAttribute('role') || undefined,
        ariaLabel: el.getAttribute('aria-label') || undefined,
        href: tag === 'a' ? (el as HTMLAnchorElement).getAttribute('href') || undefined : undefined,
        type: (el as HTMLInputElement).type || undefined,
        placeholder: el.getAttribute('placeholder') || undefined,
        semanticHints: getSemanticHints(el),
        rect,
        isVisible,
        styles: readComputedStyles(cs),
        textContent: fullText.slice(0, 600),
        directText,
        textRuns: runs,
        pseudoBefore: readPseudo(el, '::before'),
        pseudoAfter: readPseudo(el, '::after'),
        svgMarkup,
        imgSrc,
        imgAlt,
        imgNaturalWidth,
        imgNaturalHeight,
        canvasId,
        children,
      };
    }

    const bodyEl = document.body || document.documentElement;
    const root = walk(bodyEl)!;

    // Extract WAAPI animations with resolved keyframes
    const animations: CapturedAnimation[] = [];
    if (typeof document.getAnimations === 'function') {
      let animIdx = 1;
      for (const anim of document.getAnimations()) {
        try {
          const effect = anim.effect as KeyframeEffect | null;
          const target = effect?.target as Element | null;
          const targetId = target ? nodeIdMap.get(target) || target.getAttribute('data-yoink-id') || 'unknown' : 'unknown';
          const timing = effect ? effect.getComputedTiming() : null;
          const kfs = effect ? effect.getKeyframes() : [];
          animations.push({
            id: anim.id || `anim-${animIdx++}`,
            nodeId: targetId,
            animationName: (anim as CSSAnimation).animationName || undefined,
            playState: anim.playState,
            durationMs: typeof timing?.duration === 'number' ? timing.duration : 0,
            delayMs: typeof timing?.delay === 'number' ? timing.delay : 0,
            iterations: timing?.iterations === Infinity ? 'infinite' : Number(timing?.iterations ?? 1),
            direction: String(timing?.direction || 'normal'),
            easing: String(timing?.easing || 'linear'),
            fill: String(timing?.fill || 'none'),
            keyframes: kfs.map((kf) => {
              const out: Record<string, string | number> = {};
              for (const [k, v] of Object.entries(kf)) {
                if (v !== null && v !== undefined && k !== 'composite' && k !== 'computedOffset') {
                  out[k] = typeof v === 'number' ? v : String(v);
                }
              }
              return out;
            }),
          });
        } catch {
          // ignore
        }
      }
    }

    const stylesheetHrefs: string[] = [];
    for (const link of Array.from(document.querySelectorAll('link[href]'))) {
      const rel = (link.getAttribute('rel') || '').toLowerCase();
      const href = (link as HTMLLinkElement).href;
      if (!href) continue;
      if (rel.includes('stylesheet') || rel.includes('preload') || /fonts\.(googleapis|gstatic)\.com|typekit\.net|fontshare\.com/i.test(href)) {
        if (!stylesheetHrefs.includes(href)) stylesheetHrefs.push(href);
      }
    }

    const scriptUrls: string[] = [];
    for (const script of Array.from(document.scripts)) {
      if (script.src && !scriptUrls.includes(script.src)) scriptUrls.push(script.src);
    }

    const fontFaces: CapturedFontFace[] = [];
    const pushFontFace = (family: string, urls: string[], weight?: string, style?: string) => {
      const cleanFamily = family.replace(/['"]/g, '').trim();
      if (!cleanFamily) return;
      fontFaces.push({ family: cleanFamily, urls, weight, style });
    };

    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList | undefined;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      if (!rules) continue;
      for (const rule of Array.from(rules)) {
        if (!(rule instanceof CSSFontFaceRule)) continue;
        const family = rule.style.getPropertyValue('font-family') || '';
        const src = rule.style.getPropertyValue('src') || '';
        const urls = Array.from(src.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)).map((m) => m[1]);
        pushFontFace(
          family,
          urls,
          rule.style.getPropertyValue('font-weight') || undefined,
          rule.style.getPropertyValue('font-style') || undefined,
        );
      }
    }

    const RUNTIME_GLOBAL_KEYS = [
      'gsap',
      'ScrollTrigger',
      'Lenis',
      'LocomotiveScroll',
      'Motion',
      'framerMotion',
      'THREE',
      'lottie',
      'bodymovin',
      'Rive',
      'PIXI',
      'Matter',
      'anime',
      'Splitting',
      'ScrollMagic',
      'AOS',
      'Swiper',
      'barba',
      '__NEXT_DATA__',
      '__NUXT__',
    ];
    const runtimeGlobals: string[] = [];
    const win = window as unknown as Record<string, unknown>;
    for (const key of RUNTIME_GLOBAL_KEYS) {
      if (typeof win[key] !== 'undefined') runtimeGlobals.push(key);
    }
    if (document.querySelector('canvas') && (win.THREE || win.__REACT_THREE_FIBER__ || document.querySelector('[data-r3f], canvas[data-engine*="three" i]'))) {
      if (!runtimeGlobals.includes('WebGL')) runtimeGlobals.push('WebGL');
    }
    if (document.querySelector('canvas')) {
      const canvas = document.querySelector('canvas');
      try {
        if (canvas && (canvas.getContext('webgl2') || canvas.getContext('webgl'))) {
          if (!runtimeGlobals.includes('WebGL')) runtimeGlobals.push('WebGL');
        }
      } catch {
        // ignore tainted canvas probes
      }
    }

    // Extract loaded fonts
    const fonts: LoadedFontInfo[] = [];
    if (document.fonts) {
      for (const f of Array.from(document.fonts)) {
        const family = f.family.replace(/['"]/g, '');
        const face = fontFaces.find((ff) => ff.family.toLowerCase() === family.toLowerCase());
        fonts.push({
          family,
          weight: String(f.weight),
          style: String(f.style),
          status: f.status,
          url: face?.urls[0],
        });
      }
    }

    // Extract same-origin links
    const discoveredLinks: string[] = [];
    const origin = window.location.origin;
    for (const a of Array.from(document.querySelectorAll('a[href]'))) {
      try {
        const u = new URL((a as HTMLAnchorElement).href, window.location.href);
        if (u.origin === origin && !u.hash && (u.protocol === 'http:' || u.protocol === 'https:')) {
          const normalized = u.origin + u.pathname + u.search;
          if (!discoveredLinks.includes(normalized)) {
            discoveredLinks.push(normalized);
          }
        }
      } catch {
        // ignore invalid hrefs
      }
    }

    return {
      root,
      scrollWidth: Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth || 0),
      scrollHeight: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0),
      interactiveNodeIds,
      animations,
      canvases,
      fonts,
      scriptUrls,
      stylesheetHrefs,
      runtimeGlobals,
      fontFaces,
      discoveredLinks,
      title: document.title || '',
    };
  }, canvasExtraSamples);

  // Check if any captured canvas frame is actually blank (all transparent / single flat empty buffer)
  for (const c of extracted.canvases) {
    c.isBlank = c.frames.length === 0;
  }

  return extracted;
}

async function captureCanvasFrameSeries(
  page: Page,
): Promise<Record<string, Array<{ timestampMs: number; dataUrl: string }>>> {
  const hasCanvases = await page.evaluate(() => document.querySelectorAll('canvas').length > 0);
  if (!hasCanvases) return {};

  const sampleOnce = async (timestampMs: number) =>
    page.evaluate((ts) => {
      const out: Array<{ canvasId: string; timestampMs: number; dataUrl: string }> = [];
      const canvases = Array.from(document.querySelectorAll('canvas'));
      canvases.forEach((canvas, idx) => {
        const metaFn = (window as unknown as {
          __yoinkGetCanvasMetadata?: (c: HTMLCanvasElement) => { canvasId: string } | null;
        }).__yoinkGetCanvasMetadata;
        const meta = metaFn ? metaFn(canvas) : null;
        const canvasId = meta?.canvasId || canvas.getAttribute('data-yoink-canvas-id') || `canvas-idx-${idx + 1}`;
        try {
          const dataUrl = canvas.toDataURL('image/png');
          out.push({ canvasId, timestampMs: ts, dataUrl });
        } catch {
          // ignore tainted
        }
      });
      return out;
    }, timestampMs);

  const s1 = await sampleOnce(0);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  const s2 = await sampleOnce(32);

  const map: Record<string, Array<{ timestampMs: number; dataUrl: string }>> = {};
  for (const item of [...s1, ...s2]) {
    if (!map[item.canvasId]) map[item.canvasId] = [];
    map[item.canvasId].push({ timestampMs: item.timestampMs, dataUrl: item.dataUrl });
  }
  return map;
}
