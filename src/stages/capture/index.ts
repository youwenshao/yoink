import type { Browser } from 'playwright-core';
import type {
  Breakpoint,
  BreakpointCapture,
  PageCapture,
  RawAsset,
  SiteCapture,
} from '../../types/ir.js';
import { createCDPSession, launchCaptureBrowser } from './browser.js';
import { CAPTURE_INIT_SCRIPT } from './canvas-hook.js';
import { extractLiveSceneGraph } from './extractors.js';
import { captureInteractionStates } from './interactions.js';
import { NetworkTracker, waitForStabilization } from './stabilize.js';
import { defeatVirtualization } from './virtualization.js';

export const DEFAULT_BREAKPOINTS: Breakpoint[] = [
  { name: 'desktop', width: 1440, height: 900, deviceScaleFactor: 1 },
  { name: 'tablet', width: 768, height: 1024, deviceScaleFactor: 1 },
  { name: 'mobile', width: 390, height: 844, deviceScaleFactor: 1 },
];

export interface CaptureOptions {
  breakpoints?: Breakpoint[];
  executablePath?: string;
  maxScrollHeight?: number;
  maxInteractionNodes?: number;
  timeoutMs?: number;
  browser?: Browser;
}

export interface CrawlOptions extends CaptureOptions {
  maxPages?: number;
}

function classifyAssetKind(mimeType: string, url: string): RawAsset['kind'] {
  const lowerMime = mimeType.toLowerCase();
  const lowerUrl = url.toLowerCase();
  if (lowerMime.includes('svg') || lowerUrl.endsWith('.svg')) return 'svg';
  if (
    lowerMime.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|avif|ico)(\?|$)/.test(lowerUrl)
  ) {
    return 'image';
  }
  if (
    lowerMime.includes('font') ||
    lowerMime.includes('woff') ||
    /\.(woff2?|ttf|otf|eot)(\?|$)/.test(lowerUrl)
  ) {
    return 'font';
  }
  return 'other';
}

async function captureSingleBreakpoint(
  browser: Browser,
  url: string,
  breakpoint: Breakpoint,
  collectedAssets: Map<string, RawAsset>,
  options: CaptureOptions,
): Promise<{
  bpCapture: BreakpointCapture;
  title: string;
  discoveredLinks: string[];
}> {
  const context = await browser.newContext({
    viewport: { width: breakpoint.width, height: breakpoint.height },
    deviceScaleFactor: breakpoint.deviceScaleFactor ?? 1,
    colorScheme: 'light',
  });

  await context.addInitScript(CAPTURE_INIT_SCRIPT);
  const page = await context.newPage();
  const cdp = await createCDPSession(page);
  const tracker = new NetworkTracker();

  const warnings: string[] = [];

  page.on('response', async (response) => {
    try {
      const status = response.status();
      if (status < 200 || status >= 400) return;
      const headers = response.headers();
      const ct = (headers['content-type'] || '').split(';')[0].trim();
      const resUrl = response.url();
      const kind = classifyAssetKind(ct, resUrl);
      if (kind === 'image' || kind === 'font' || kind === 'svg') {
        if (collectedAssets.has(resUrl)) return;
        const body = await response.body();
        if (body.length > 0 && body.length <= 8 * 1024 * 1024) {
          collectedAssets.set(resUrl, {
            url: resUrl,
            kind,
            mimeType: ct || (kind === 'svg' ? 'image/svg+xml' : 'application/octet-stream'),
            base64: body.toString('base64'),
            byteLength: body.byteLength,
          });
        }
      }
    } catch {
      // Response body may be unavailable for redirects or aborted requests
    }
  });

  try {
    await tracker.attach(cdp);
    await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: options.timeoutMs ?? 30000,
    });

    const initStabilize = await waitForStabilization(page, tracker, {
      networkQuietMs: 250,
      mutationQuietMs: 200,
      maxWaitMs: 8000,
    });
    if (!initStabilize.stabilized) {
      warnings.push(`Initial stabilization reached maxWait (${initStabilize.waitMs}ms)`);
    }

    const virt = await defeatVirtualization(page, tracker, options.maxScrollHeight ?? 15000);

    // Final settle before extracting scene graph and taking screenshots
    const finalStabilize = await waitForStabilization(page, tracker, {
      networkQuietMs: 200,
      mutationQuietMs: 180,
      maxWaitMs: 4000,
    });

    const extracted = await extractLiveSceneGraph(page);

    // Capture interaction states via CDP CSS.forcePseudoState
    const { stateDeltas, probedCount } = await captureInteractionStates(
      page,
      cdp,
      extracted.interactiveNodeIds,
      options.maxInteractionNodes ?? 40,
    );

    // Capture viewport + full-page screenshots after scrolling back to top
    await page.evaluate(() => window.scrollTo(0, 0));
    const viewportShot = await page.screenshot({ fullPage: false, type: 'png' });
    const fullPageShot = await page.screenshot({ fullPage: true, type: 'png' });

    const bpCapture: BreakpointCapture = {
      breakpoint,
      scrollWidth: extracted.scrollWidth,
      scrollHeight: extracted.scrollHeight,
      root: extracted.root,
      viewportScreenshotBase64: viewportShot.toString('base64'),
      fullPageScreenshotBase64: fullPageShot.toString('base64'),
      animations: extracted.animations,
      canvases: extracted.canvases,
      stateDeltas,
      fonts: extracted.fonts,
      scriptUrls: extracted.scriptUrls,
      stylesheetHrefs: extracted.stylesheetHrefs,
      runtimeGlobals: extracted.runtimeGlobals,
      fontFaces: extracted.fontFaces,
      diagnostics: {
        stabilized: initStabilize.stabilized && finalStabilize.stabilized,
        stabilizeWaitMs: initStabilize.waitMs + finalStabilize.waitMs,
        networkInflightAtEnd: finalStabilize.networkInflightAtEnd,
        scrollPasses: virt.scrollPasses,
        forcedIntersectionCount: virt.forcedIntersectionCount,
        lazyImagesForced: virt.lazyImagesForced,
        interactionNodesProbed: probedCount,
        warnings,
      },
    };

    return {
      bpCapture,
      title: extracted.title,
      discoveredLinks: extracted.discoveredLinks,
    };
  } finally {
    tracker.detach();
    await context.close();
  }
}

export async function capturePage(
  url: string,
  options: CaptureOptions = {},
): Promise<PageCapture> {
  const breakpoints = options.breakpoints ?? DEFAULT_BREAKPOINTS;
  const ownBrowser = !options.browser;
  const browser = options.browser ?? (await launchCaptureBrowser({ executablePath: options.executablePath }));

  try {
    const collectedAssets = new Map<string, RawAsset>();
    const bpResults: Record<string, BreakpointCapture> = {};
    let title = '';
    const discoveredLinks = new Set<string>();

    for (const bp of breakpoints) {
      const res = await captureSingleBreakpoint(browser, url, bp, collectedAssets, options);
      bpResults[bp.name] = res.bpCapture;
      if (!title && res.title) title = res.title;
      for (const link of res.discoveredLinks) {
        discoveredLinks.add(link);
      }
    }

    const parsed = new URL(url);
    return {
      url,
      pathname: parsed.pathname || '/',
      title,
      capturedAt: new Date().toISOString(),
      breakpoints: bpResults,
      rawAssets: Array.from(collectedAssets.values()),
      discoveredLinks: Array.from(discoveredLinks),
    };
  } finally {
    if (ownBrowser) {
      await browser.close();
    }
  }
}

export async function crawlSite(
  entryUrl: string,
  options: CrawlOptions = {},
): Promise<SiteCapture> {
  const maxPages = Math.max(1, options.maxPages ?? 3);
  const parsedEntry = new URL(entryUrl);
  const origin = parsedEntry.origin;

  const ownBrowser = !options.browser;
  const browser = options.browser ?? (await launchCaptureBrowser({ executablePath: options.executablePath }));

  try {
    const visited = new Set<string>();
    const queue: string[] = [normalizeUrl(entryUrl)];
    const pages: PageCapture[] = [];

    while (queue.length > 0 && pages.length < maxPages) {
      const nextUrl = queue.shift()!;
      if (visited.has(nextUrl)) continue;
      visited.add(nextUrl);

      const pageCapture = await capturePage(nextUrl, {
        ...options,
        browser,
      });
      pages.push(pageCapture);

      for (const link of pageCapture.discoveredLinks) {
        const norm = normalizeUrl(link);
        try {
          if (new URL(norm).origin === origin && !visited.has(norm) && !queue.includes(norm)) {
            queue.push(norm);
          }
        } catch {
          // skip
        }
      }
    }

    return {
      entryUrl,
      origin,
      capturedAt: new Date().toISOString(),
      pages,
    };
  } finally {
    if (ownBrowser) {
      await browser.close();
    }
  }
}

function normalizeUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = '';
  if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
    u.pathname = u.pathname.slice(0, -1);
  }
  return u.toString();
}
