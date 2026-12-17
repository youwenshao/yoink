import type { Page } from 'playwright-core';
import { type NetworkTracker, waitForStabilization } from './stabilize.js';

export interface VirtualizationResult {
  scrollPasses: number;
  forcedIntersectionCount: number;
  lazyImagesForced: number;
}

/**
 * Defeats scroll-gated lazy loading, virtualized content, and IntersectionObservers:
 * 1. Forces eager loading on `loading="lazy"` images and common `data-src` attributes.
 * 2. Fires synthetic intersection events via `window.__yoinkForceIntersect()`.
 * 3. Steps through the page in 85% viewport-height tiles, stabilizing at each tile.
 * 4. Restores scroll position to (0, 0) and re-stabilizes.
 */
export async function defeatVirtualization(
  page: Page,
  tracker: NetworkTracker,
  maxScrollHeight = 15000,
): Promise<VirtualizationResult> {
  const lazyImagesForced = await page.evaluate(() => {
    let count = 0;
    const imgs = document.querySelectorAll('img');
    for (const img of imgs) {
      if (img.getAttribute('loading') === 'lazy') {
        img.setAttribute('loading', 'eager');
        count++;
      }
      const dataSrc = img.getAttribute('data-src') || img.getAttribute('data-lazy-src');
      if (dataSrc && !img.getAttribute('src')) {
        img.setAttribute('src', dataSrc);
        count++;
      }
    }
    return count;
  });

  let forcedIntersectionCount = await page.evaluate(() => {
    const fn = (window as unknown as { __yoinkForceIntersect?: () => number }).__yoinkForceIntersect;
    return typeof fn === 'function' ? fn() : 0;
  });

  const dims = await page.evaluate(() => ({
    viewportHeight: window.innerHeight || 900,
    scrollHeight: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0),
  }));

  const step = Math.max(200, Math.floor(dims.viewportHeight * 0.85));
  const limit = Math.min(dims.scrollHeight, maxScrollHeight);
  let scrollPasses = 0;

  for (let y = step; y < limit; y += step) {
    scrollPasses++;
    await page.evaluate((scrollY) => {
      window.scrollTo({ top: scrollY, left: 0, behavior: 'instant' as ScrollBehavior });
    }, y);

    const extraForced = await page.evaluate(() => {
      const fn = (window as unknown as { __yoinkForceIntersect?: () => number }).__yoinkForceIntersect;
      return typeof fn === 'function' ? fn() : 0;
    });
    forcedIntersectionCount += extraForced;

    await waitForStabilization(page, tracker, {
      networkQuietMs: 120,
      mutationQuietMs: 100,
      maxWaitMs: 2500,
    });
  }

  // Wait for any newly triggered <img> elements to decode
  await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll('img'));
    await Promise.all(
      imgs.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 1500);
          img.addEventListener(
            'load',
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true },
          );
          img.addEventListener(
            'error',
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true },
          );
        });
      }),
    );
  });

  // Restore scroll to top
  await page.evaluate(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  });

  await waitForStabilization(page, tracker, {
    networkQuietMs: 150,
    mutationQuietMs: 150,
    maxWaitMs: 3000,
  });

  return {
    scrollPasses,
    forcedIntersectionCount,
    lazyImagesForced,
  };
}
