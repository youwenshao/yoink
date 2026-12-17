import type { Browser } from 'playwright-core';
import type { Breakpoint, Rect } from '../../types/ir.js';

export interface HermeticRenderResult {
  breakpoint: Breakpoint;
  hermetic: boolean;
  blockedExternalRequests: string[];
  screenshotBase64: string;
  scrollHeight: number;
  boxes: Record<string, Rect>;
}

/**
 * Renders an internal verification snapshot HTML string inside a strictly hermetic
 * headless Chromium context: every external http/https request is intercepted, recorded,
 * and aborted via page.route('** /*'). Only data: and about:blank URLs are permitted.
 */
export async function renderHermetically(
  browser: Browser,
  snapshotHtml: string,
  breakpoints: Breakpoint[],
): Promise<Record<string, HermeticRenderResult>> {
  const results: Record<string, HermeticRenderResult> = {};

  for (const bp of breakpoints) {
    const context = await browser.newContext({
      viewport: { width: bp.width, height: bp.height },
      deviceScaleFactor: bp.deviceScaleFactor ?? 1,
      colorScheme: 'light',
    });
    const page = await context.newPage();
    const blockedExternalRequests: string[] = [];

    await page.route('**/*', async (route) => {
      const reqUrl = route.request().url();
      if (
        reqUrl.startsWith('about:') ||
        reqUrl.startsWith('data:') ||
        reqUrl.startsWith('blob:')
      ) {
        await route.continue();
        return;
      }
      blockedExternalRequests.push(reqUrl);
      await route.abort('blockedbyclient');
    });

    try {
      await page.setContent(snapshotHtml, { waitUntil: 'load' });
      await page.evaluate(async () => {
        if (document.fonts && document.fonts.ready) {
          await Promise.race([
            document.fonts.ready,
            new Promise<void>((r) => setTimeout(r, 1500)),
          ]);
        }
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
      });

      const metrics = await page.evaluate(() => {
        const boxes: Record<string, { x: number; y: number; width: number; height: number }> = {};
        const sx = window.scrollX || 0;
        const sy = window.scrollY || 0;
        const els = document.querySelectorAll('[data-yoink-id]');
        for (const el of els) {
          const id = el.getAttribute('data-yoink-id');
          if (!id) continue;
          const r = el.getBoundingClientRect();
          boxes[id] = {
            x: Math.round((r.left + sx) * 100) / 100,
            y: Math.round((r.top + sy) * 100) / 100,
            width: Math.round(r.width * 100) / 100,
            height: Math.round(r.height * 100) / 100,
          };
        }
        const scrollHeight = Math.max(
          document.documentElement.scrollHeight,
          document.body?.scrollHeight || 0,
        );
        return { boxes, scrollHeight };
      });

      const shot = await page.screenshot({ fullPage: true, type: 'png' });

      results[bp.name] = {
        breakpoint: bp,
        hermetic: blockedExternalRequests.length === 0,
        blockedExternalRequests,
        screenshotBase64: shot.toString('base64'),
        scrollHeight: metrics.scrollHeight,
        boxes: metrics.boxes,
      };
    } finally {
      await context.close();
    }
  }

  return results;
}
