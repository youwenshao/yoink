import { describe, expect, it } from 'vitest';
import { normalizeCapture } from '../../src/stages/normalize/index.js';
import type { PageCapture } from '../../src/types/ir.js';
import { makeNode } from '../fixtures/mock-ir.js';

describe('normalizer stage', () => {
  it('deduplicates identical assets by SHA-256, resolves imgAssetHash, and prunes invisible leaves', () => {
    const pngBase64 = Buffer.from('fake-png-payload-123').toString('base64');
    const root = makeNode({
      id: 'body',
      tag: 'body',
      rect: { x: 0, y: 0, width: 1440, height: 900 },
      children: [
        makeNode({
          id: 'img1',
          tag: 'img',
          imgSrc: 'https://example.test/a.png',
          rect: { x: 0, y: 0, width: 100, height: 100 },
        }),
        makeNode({
          id: 'img2',
          tag: 'img',
          imgSrc: 'https://example.test/b.png',
          rect: { x: 120, y: 0, width: 100, height: 100 },
        }),
        makeNode({
          id: 'hidden-leaf',
          tag: 'div',
          isVisible: false,
          rect: { x: 0, y: 0, width: 0, height: 0 },
        }),
      ],
    });

    const capture: PageCapture = {
      url: 'https://example.test/',
      pathname: '/',
      title: 'Test',
      capturedAt: new Date().toISOString(),
      discoveredLinks: [],
      rawAssets: [
        {
          url: 'https://example.test/a.png',
          kind: 'image',
          mimeType: 'image/png',
          base64: pngBase64,
          byteLength: 19,
        },
        {
          url: 'https://example.test/b.png',
          kind: 'image',
          mimeType: 'image/png',
          base64: pngBase64,
          byteLength: 19,
        },
      ],
      breakpoints: {
        desktop: {
          breakpoint: { name: 'desktop', width: 1440, height: 900 },
          scrollWidth: 1440,
          scrollHeight: 900,
          root,
          viewportScreenshotBase64: '',
          fullPageScreenshotBase64: '',
          animations: [],
          canvases: [],
          stateDeltas: [],
          fonts: [],
          diagnostics: {
            stabilized: true,
            stabilizeWaitMs: 10,
            networkInflightAtEnd: 0,
            scrollPasses: 0,
            forcedIntersectionCount: 0,
            lazyImagesForced: 0,
            interactionNodesProbed: 0,
            warnings: [],
          },
        },
      },
    };

    const norm = normalizeCapture(capture);
    expect(Object.keys(norm.assets)).toHaveLength(1);
    expect(norm.stats.deduplicatedAssets).toBe(1);
    expect(norm.stats.totalNodesAfterPrune).toBe(3); // body + img1 + img2 (hidden-leaf pruned)
    const img1 = norm.breakpoints.desktop.root.children[0];
    const img2 = norm.breakpoints.desktop.root.children[1];
    expect(img1.imgAssetHash).toBe(img2.imgAssetHash);
    expect(img1.imgAssetHash?.startsWith('sha256:')).toBe(true);
  });
});
