import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { capturePage } from '../../src/stages/capture/index.js';
import { startFixtureServer, type FixtureServer } from '../fixtures/fixture-server.js';

describe('capture stage integration (headless Chrome + CDP)', () => {
  let server: FixtureServer;

  beforeAll(async () => {
    server = await startFixtureServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('captures stabilized DOM, IntersectionObserver lazy reveal, :hover deltas, WAAPI keyframes, and WebGL2 shaders', async () => {
    const capture = await capturePage(server.url, {
      breakpoints: [{ name: 'desktop', width: 1440, height: 900 }],
    });

    const desktop = capture.breakpoints.desktop;
    expect(desktop).toBeDefined();
    expect(desktop.diagnostics.stabilized).toBe(true);

    // 1. Virtualization / IntersectionObserver defeated
    expect(desktop.diagnostics.forcedIntersectionCount).toBeGreaterThanOrEqual(1);
    const jsonTree = JSON.stringify(desktop.root);
    expect(jsonTree).toContain('Viewport intersection confirmed');

    // 2. Lazy-loaded local PNG asset captured
    const imgAsset = capture.rawAssets.find((a) => a.url.endsWith('/assets/hero-diagram.png'));
    expect(imgAsset).toBeDefined();
    expect(imgAsset!.kind).toBe('image');

    // 3. CDP CSS.forcePseudoState :hover deltas captured
    const hoverDeltas = desktop.stateDeltas.filter((d) => d.pseudoState === 'hover');
    expect(hoverDeltas.length).toBeGreaterThanOrEqual(1);

    // 4. Web Animations API keyframes captured
    expect(desktop.animations.length).toBeGreaterThanOrEqual(1);
    expect(desktop.animations[0].keyframes.length).toBeGreaterThanOrEqual(2);

    // 5. WebGL2 canvas captured with vertex + fragment GLSL shaders and non-blank frame PNG
    expect(desktop.canvases.length).toBe(1);
    const glCanvas = desktop.canvases[0];
    expect(glCanvas.contextType === 'webgl2' || glCanvas.contextType === 'webgl').toBe(true);
    expect(glCanvas.shaders.some((s) => s.type === 'vertex' && s.source.includes('gl_Position'))).toBe(true);
    expect(glCanvas.shaders.some((s) => s.type === 'fragment' && s.source.includes('gl_FragColor'))).toBe(true);
    expect(glCanvas.frames.length).toBeGreaterThanOrEqual(1);

    // Verify captured canvas frame is actually non-blank (contains colored pixels)
    const frameBase64 = glCanvas.frames[0].dataUrl.split(',')[1];
    const framePng = PNG.sync.read(Buffer.from(frameBase64, 'base64'));
    let nonZeroAlphaPixels = 0;
    let maxColorChannel = 0;
    for (let i = 0; i < framePng.data.length; i += 4) {
      if (framePng.data[i + 3] > 0) nonZeroAlphaPixels++;
      maxColorChannel = Math.max(maxColorChannel, framePng.data[i], framePng.data[i + 1], framePng.data[i + 2]);
    }
    expect(nonZeroAlphaPixels).toBeGreaterThan(100);
    expect(maxColorChannel).toBeGreaterThan(50);

    // 6. Loaded fonts, script URLs, and runtime library globals
    expect(desktop.fonts.some((f) => f.family === 'YoinkFixture Display')).toBe(true);
    expect(desktop.scriptUrls?.some((src) => src.includes('/assets/gsap.min.js'))).toBe(true);
    expect(desktop.runtimeGlobals).toEqual(expect.arrayContaining(['gsap', 'Lenis']));
  });
});
