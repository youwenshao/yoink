import { PNG } from 'pngjs';
import type { DistilledSite } from '../../src/types/distill.js';
import type {
  BreakpointCapture,
  ComputedNode,
  NormalizedSiteCapture,
} from '../../src/types/ir.js';
import { distillSite } from '../../src/stages/distill/index.js';
import { normalizeSite } from '../../src/stages/normalize/index.js';
import { makeNode } from './mock-ir.js';

export function makeSolidPngBase64(width: number, height: number, rgb: [number, number, number] = [248, 250, 252]): string {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const band = y < 80 ? 0 : y < 360 ? 1 : 2;
      png.data[idx] = Math.min(255, rgb[0] - band * 12);
      png.data[idx + 1] = Math.min(255, rgb[1] - band * 8);
      png.data[idx + 2] = Math.min(255, rgb[2] - band * 4);
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png).toString('base64');
}

export function makeFixturePageTree(): ComputedNode {
  return makeNode(
    {
      id: 'body',
      tag: 'body',
      rect: { x: 0, y: 0, width: 1440, height: 980 },
      children: [
        makeNode(
          {
            id: 'hdr',
            tag: 'header',
            semanticHints: ['header', 'navbar'],
            rect: { x: 0, y: 0, width: 1440, height: 80 },
            children: [
              makeNode(
                { id: 'brand', tag: 'a', directText: 'Aether Studio', rect: { x: 32, y: 24, width: 140, height: 28 } },
                { fontSize: '20px', fontWeight: '700', fontFamily: '"Fraunces", Georgia, serif', color: 'rgb(15, 23, 42)' },
              ),
              makeNode(
                {
                  id: 'nav',
                  tag: 'nav',
                  rect: { x: 900, y: 20, width: 500, height: 40 },
                  children: [
                    makeNode(
                      { id: 'nav-a', tag: 'a', directText: 'Overview', rect: { x: 900, y: 24, width: 80, height: 24 } },
                      { fontSize: '14px', fontFamily: 'system-ui, "Inter", sans-serif' },
                    ),
                    makeNode(
                      { id: 'nav-cta', tag: 'button', directText: 'Launch Console', rect: { x: 1200, y: 20, width: 140, height: 40 } },
                      {
                        display: 'inline-flex',
                        backgroundColor: 'rgb(79, 70, 229)',
                        color: 'rgb(255, 255, 255)',
                        paddingTop: '12px',
                        paddingBottom: '12px',
                        paddingLeft: '24px',
                        paddingRight: '24px',
                        borderTopLeftRadius: '8px',
                        fontSize: '14px',
                        fontWeight: '600',
                      },
                    ),
                  ],
                },
                { display: 'flex', flexDirection: 'row', alignItems: 'center', columnGap: '24px' },
              ),
            ],
          },
          {
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: 'rgb(255, 255, 255)',
            paddingLeft: '32px',
            paddingRight: '32px',
          },
        ),
        makeNode(
          {
            id: 'hero',
            tag: 'section',
            semanticHints: ['hero'],
            rect: { x: 0, y: 80, width: 1440, height: 360 },
            children: [
              makeNode(
                {
                  id: 'hero-badge',
                  tag: 'span',
                  semanticHints: ['badge'],
                  directText: 'Release 4.2 Telemetry Engine',
                  rect: { x: 32, y: 112, width: 220, height: 24 },
                },
                { fontSize: '12px', fontWeight: '600', color: 'rgb(79, 70, 229)', backgroundColor: 'rgb(224, 231, 255)' },
              ),
              makeNode(
                {
                  id: 'hero-h1',
                  tag: 'h1',
                  directText: 'Observability infrastructure engineered for high-frequency workloads',
                  rect: { x: 32, y: 152, width: 760, height: 112 },
                },
                {
                  fontSize: '48px',
                  fontWeight: '800',
                  lineHeight: '56px',
                  fontFamily: '"Fraunces", Georgia, serif',
                  color: 'rgb(15, 23, 42)',
                },
              ),
              makeNode(
                {
                  id: 'hero-sub',
                  tag: 'p',
                  directText: 'Inspect live execution graphs, trace cross-region queues, and replay deterministic snapshots from one unified studio.',
                  rect: { x: 32, y: 276, width: 640, height: 56 },
                },
                { fontSize: '18px', lineHeight: '28px', fontFamily: 'system-ui, "Inter", sans-serif', color: 'rgb(71, 85, 105)' },
              ),
              makeNode(
                {
                  id: 'hero-img',
                  tag: 'img',
                  imgSrc: 'https://origin.example/hero.png',
                  rect: { x: 900, y: 140, width: 420, height: 220 },
                },
                { objectFit: 'cover' },
              ),
            ],
          },
          {
            display: 'flex',
            flexDirection: 'column',
            backgroundColor: 'rgb(248, 250, 252)',
            paddingTop: '32px',
            paddingLeft: '32px',
            rowGap: '24px',
          },
        ),
        makeNode(
          {
            id: 'ftr',
            tag: 'footer',
            semanticHints: ['footer'],
            rect: { x: 0, y: 900, width: 1440, height: 80 },
            children: [
              makeNode(
                {
                  id: 'ftr-copy',
                  tag: 'p',
                  directText: 'Copyright 2026 Aether Telemetry Systems. All rights reserved.',
                  rect: { x: 32, y: 924, width: 520, height: 20 },
                },
                { fontSize: '14px', color: 'rgb(203, 213, 225)' },
              ),
            ],
          },
          { backgroundColor: 'rgb(15, 23, 42)', paddingTop: '32px', paddingLeft: '32px' },
        ),
      ],
    },
    { backgroundColor: 'rgb(248, 250, 252)', fontFamily: 'system-ui, "Inter", sans-serif' },
  );
}

export function makeMockNormalizedSite(): NormalizedSiteCapture {
  const screenshot = makeSolidPngBase64(1440, 980);
  const root = makeFixturePageTree();
  const desktop: BreakpointCapture = {
    breakpoint: { name: 'desktop', width: 1440, height: 900, deviceScaleFactor: 1 },
    scrollWidth: 1440,
    scrollHeight: 980,
    root,
    viewportScreenshotBase64: makeSolidPngBase64(1440, 900),
    fullPageScreenshotBase64: screenshot,
    animations: [
      {
        id: 'anim-hero-badge',
        nodeId: 'hero-badge',
        animationName: 'pulse',
        playState: 'running',
        durationMs: 2400,
        delayMs: 0,
        iterations: 'infinite',
        direction: 'normal',
        easing: 'ease-in-out',
        fill: 'none',
        keyframes: [{ offset: 0, opacity: 1 }, { offset: 1, opacity: 0.88 }],
      },
    ],
    canvases: [],
    stateDeltas: [
      {
        nodeId: 'nav-cta',
        pseudoState: 'hover',
        changes: {
          backgroundColor: { before: 'rgb(79, 70, 229)', after: 'rgb(67, 56, 202)' },
        },
      },
    ],
    fonts: [
      { family: 'Fraunces', weight: '800', style: 'normal', status: 'loaded', url: 'https://fonts.gstatic.com/s/fraunces/v1.woff2' },
      { family: 'Inter', weight: '400', style: 'normal', status: 'loaded', url: 'https://fonts.gstatic.com/s/inter/v1.woff2' },
    ],
    scriptUrls: ['https://cdn.example.test/gsap.min.js', 'https://cdn.example.test/lenis.min.js'],
    stylesheetHrefs: ['https://fonts.googleapis.com/css2?family=Fraunces&family=Inter'],
    runtimeGlobals: ['gsap', 'Lenis'],
    fontFaces: [
      { family: 'Fraunces', weight: '800', style: 'normal', urls: ['https://fonts.gstatic.com/s/fraunces/v1.woff2'] },
      { family: 'Inter', weight: '400', style: 'normal', urls: ['https://fonts.gstatic.com/s/inter/v1.woff2'] },
    ],
    diagnostics: {
      stabilized: true,
      stabilizeWaitMs: 10,
      networkInflightAtEnd: 0,
      scrollPasses: 1,
      forcedIntersectionCount: 0,
      lazyImagesForced: 0,
      interactionNodesProbed: 1,
      warnings: [],
    },
  };

  return {
    entryUrl: 'https://origin.example/',
    origin: 'https://origin.example',
    capturedAt: '2026-12-20T00:00:00.000Z',
    pages: [
      {
        url: 'https://origin.example/',
        pathname: '/',
        title: 'Aether Studio — Distributed Signal Architecture',
        capturedAt: '2026-12-20T00:00:00.000Z',
        breakpoints: { desktop },
        assets: {},
        urlToAssetHash: {},
        stats: {
          totalNodesBeforePrune: 12,
          totalNodesAfterPrune: 12,
          deduplicatedAssets: 0,
          totalAssetBytes: 0,
        },
      },
    ],
    sharedAssets: {},
  };
}

export function makeMockDistilledSite(): DistilledSite {
  return distillSite(makeMockNormalizedSite());
}

export function normalizeMockCapture(): NormalizedSiteCapture {
  return normalizeSite({
    entryUrl: 'https://origin.example/',
    origin: 'https://origin.example',
    capturedAt: '2026-12-20T00:00:00.000Z',
    pages: [
      {
        url: 'https://origin.example/',
        pathname: '/',
        title: 'Aether Studio',
        capturedAt: '2026-12-20T00:00:00.000Z',
        breakpoints: makeMockNormalizedSite().pages[0].breakpoints,
        rawAssets: [],
        discoveredLinks: [],
      },
    ],
  });
}
