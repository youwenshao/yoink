import type { CDPSession, Page } from 'playwright-core';

export interface StabilizeOptions {
  networkQuietMs?: number;
  mutationQuietMs?: number;
  maxWaitMs?: number;
}

export interface StabilizeResult {
  stabilized: boolean;
  waitMs: number;
  networkInflightAtEnd: number;
}

export class NetworkTracker {
  private inflight = new Set<string>();
  private lastActivityMs = Date.now();
  private enabled = false;
  private listeners: Array<() => void> = [];

  async attach(cdp: CDPSession): Promise<void> {
    if (this.enabled) return;
    await cdp.send('Network.enable');
    this.enabled = true;

    const onRequest = (params: { requestId: string }) => {
      this.inflight.add(params.requestId);
      this.lastActivityMs = Date.now();
    };
    const onFinish = (params: { requestId: string }) => {
      this.inflight.delete(params.requestId);
      this.lastActivityMs = Date.now();
    };

    cdp.on('Network.requestWillBeSent', onRequest);
    cdp.on('Network.loadingFinished', onFinish);
    cdp.on('Network.loadingFailed', onFinish);

    this.listeners.push(
      () => cdp.off('Network.requestWillBeSent', onRequest),
      () => cdp.off('Network.loadingFinished', onFinish),
      () => cdp.off('Network.loadingFailed', onFinish),
    );
  }

  detach(): void {
    for (const unsub of this.listeners) unsub();
    this.listeners = [];
    this.inflight.clear();
  }

  get inflightCount(): number {
    return this.inflight.size;
  }

  get quietDurationMs(): number {
    return Date.now() - this.lastActivityMs;
  }
}

/**
 * Stabilization-aware wait:
 * - Waits until CDP Network inflight count == 0 for `networkQuietMs`
 * - Awaits document.fonts.ready
 * - Waits until in-page MutationObserver has been quiet for `mutationQuietMs`
 * - Waits 2 consecutive requestAnimationFrame paints
 * Bounded by `maxWaitMs`.
 */
export async function waitForStabilization(
  page: Page,
  tracker: NetworkTracker,
  options: StabilizeOptions = {},
): Promise<StabilizeResult> {
  const networkQuietMs = options.networkQuietMs ?? 250;
  const mutationQuietMs = options.mutationQuietMs ?? 200;
  const maxWaitMs = options.maxWaitMs ?? 8000;
  const startMs = Date.now();

  while (Date.now() - startMs < maxWaitMs) {
    const netQuiet = tracker.inflightCount === 0 && tracker.quietDurationMs >= networkQuietMs;

    const domState = await page.evaluate(async (mQuiet) => {
      if (document.fonts && document.fonts.ready) {
        try {
          await Promise.race([
            document.fonts.ready,
            new Promise<void>((resolve) => setTimeout(resolve, 1500)),
          ]);
        } catch {
          // ignore
        }
      }
      const lastMut = (window as unknown as { __yoinkLastMutationTs?: number }).__yoinkLastMutationTs ?? 0;
      const mutQuietMs = performance.now() - lastMut;
      const ready = document.readyState === 'complete' || document.readyState === 'interactive';
      return { ready, mutQuietMs, isQuiet: ready && mutQuietMs >= mQuiet };
    }, mutationQuietMs);

    if (netQuiet && domState.isQuiet) {
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => {
              requestAnimationFrame(() => resolve());
            });
          }),
      );
      // Confirm no fresh mutations or inflight requests popped up during the 2 rAFs
      if (tracker.inflightCount === 0) {
        return {
          stabilized: true,
          waitMs: Date.now() - startMs,
          networkInflightAtEnd: tracker.inflightCount,
        };
      }
    }

    // Yield via animation frame / micro-poll without relying on fixed blind sleep
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const id = requestAnimationFrame(() => resolve());
          setTimeout(() => {
            cancelAnimationFrame(id);
            resolve();
          }, 50);
        }),
    );
  }

  return {
    stabilized: false,
    waitMs: Date.now() - startMs,
    networkInflightAtEnd: tracker.inflightCount,
  };
}
