import type {
  BreakpointCapture,
  NormalizedCapture,
  NormalizedSiteCapture,
  PageCapture,
  SiteCapture,
} from '../../types/ir.js';
import { ContentAddressedAssetStore } from './asset-store.js';
import { normalizeAndPruneTree } from './style-normalizer.js';

export function normalizeCapture(
  capture: PageCapture,
  sharedStore?: ContentAddressedAssetStore,
): NormalizedCapture {
  const store = sharedStore ?? new ContentAddressedAssetStore();

  for (const rawAsset of capture.rawAssets) {
    store.addRawAsset(rawAsset);
  }

  let totalBefore = 0;
  let totalAfter = 0;
  const normalizedBreakpoints: Record<string, BreakpointCapture> = {};

  for (const [bpName, bpCapture] of Object.entries(capture.breakpoints)) {
    // Hash canvas frames into the content-addressed asset store
    const updatedCanvases = bpCapture.canvases.map((c) => {
      const hashes: string[] = [];
      for (const frame of c.frames) {
        const h = store.addDataUri(frame.dataUrl, 'canvas-frame');
        if (h) hashes.push(h);
      }
      return {
        ...c,
        frameAssetHashes: hashes,
      };
    });

    const treeRes = normalizeAndPruneTree(bpCapture.root, store);
    totalBefore += treeRes.beforeCount;
    totalAfter += treeRes.afterCount;

    normalizedBreakpoints[bpName] = {
      ...bpCapture,
      root: treeRes.node ?? bpCapture.root,
      canvases: updatedCanvases,
    };
  }

  return {
    url: capture.url,
    pathname: capture.pathname,
    title: capture.title,
    capturedAt: capture.capturedAt,
    breakpoints: normalizedBreakpoints,
    assets: store.getManifest(),
    urlToAssetHash: store.getUrlMap(),
    stats: {
      totalNodesBeforePrune: totalBefore,
      totalNodesAfterPrune: totalAfter,
      deduplicatedAssets: store.getDeduplicatedCount(),
      totalAssetBytes: store.getTotalBytes(),
    },
  };
}

export function normalizeSite(site: SiteCapture): NormalizedSiteCapture {
  const sharedStore = new ContentAddressedAssetStore();
  const pages = site.pages.map((page) => normalizeCapture(page, sharedStore));

  return {
    entryUrl: site.entryUrl,
    origin: site.origin,
    capturedAt: site.capturedAt,
    pages,
    sharedAssets: sharedStore.getManifest(),
  };
}
