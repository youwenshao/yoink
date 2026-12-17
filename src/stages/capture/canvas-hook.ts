/**
 * Pre-load script injected via context.addInitScript() before any page JS executes.
 *
 * Responsibilities:
 * 1. Wrap IntersectionObserver so lazy sections can be force-triggered via __yoinkForceIntersect().
 * 2. Hook HTMLCanvasElement.prototype.getContext to inject preserveDrawingBuffer: true for WebGL
 *    so canvas.toDataURL() captures live framebuffers rather than cleared buffers.
 * 3. Hook WebGLRenderingContext / WebGL2RenderingContext shaderSource & createShader so every
 *    compiled vertex & fragment GLSL shader is recorded per canvas element.
 * 4. Track DOM mutation timestamps via MutationObserver for stabilization-aware capture.
 */
export const CAPTURE_INIT_SCRIPT = `(() => {
  if (window.__yoinkInitInstalled) return;
  window.__yoinkInitInstalled = true;

  // --- 1. Mutation activity tracker ---
  window.__yoinkLastMutationTs = performance.now();
  const installMutationTracker = () => {
    const target = document.documentElement || document;
    if (!target) return;
    try {
      const mo = new MutationObserver(() => {
        window.__yoinkLastMutationTs = performance.now();
      });
      mo.observe(target, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
    } catch {
      // Ignore if document is not ready yet; DOMContentLoaded retries
    }
  };
  installMutationTracker();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installMutationTracker, { once: true });
  }

  // --- 2. IntersectionObserver wrapper to defeat virtualization/lazy sections ---
  const NativeIO = window.IntersectionObserver;
  const observerRecords = new Set();

  if (typeof NativeIO === 'function') {
    class YoinkIntersectionObserver {
      constructor(callback, options) {
        this._callback = callback;
        this._targets = new Set();
        this._native = new NativeIO(callback, options);
        observerRecords.add(this);
      }
      get root() { return this._native.root; }
      get rootMargin() { return this._native.rootMargin; }
      get thresholds() { return this._native.thresholds; }
      observe(target) {
        this._targets.add(target);
        return this._native.observe(target);
      }
      unobserve(target) {
        this._targets.delete(target);
        return this._native.unobserve(target);
      }
      disconnect() {
        this._targets.clear();
        observerRecords.delete(this);
        return this._native.disconnect();
      }
      takeRecords() {
        return this._native.takeRecords();
      }
      __forceAll() {
        if (this._targets.size === 0) return 0;
        const entries = [];
        const now = performance.now();
        for (const target of this._targets) {
          if (!target || typeof target.getBoundingClientRect !== 'function') continue;
          const rect = target.getBoundingClientRect();
          entries.push({
            target,
            time: now,
            boundingClientRect: rect,
            intersectionRect: rect,
            rootBounds: {
              x: 0,
              y: 0,
              top: 0,
              left: 0,
              right: window.innerWidth,
              bottom: window.innerHeight,
              width: window.innerWidth,
              height: window.innerHeight,
            },
            intersectionRatio: 1,
            isIntersecting: true,
          });
        }
        if (entries.length > 0) {
          try {
            this._callback(entries, this);
          } catch {
            // Keep resilient if target callback throws
          }
        }
        return entries.length;
      }
    }
    window.IntersectionObserver = YoinkIntersectionObserver;
  }

  window.__yoinkForceIntersect = () => {
    let forced = 0;
    for (const rec of observerRecords) {
      forced += rec.__forceAll();
    }
    return forced;
  };

  // --- 3. Canvas & WebGL shader instrumentation ---
  const canvasRegistry = new WeakMap();
  const shaderToCanvas = new WeakMap();
  const shaderToType = new WeakMap();
  const contextToCanvas = new WeakMap();
  let nextCanvasCounter = 1;

  function ensureCanvasEntry(canvas) {
    let entry = canvasRegistry.get(canvas);
    if (!entry) {
      entry = {
        canvasId: 'canvas-' + (nextCanvasCounter++),
        contextType: 'unknown',
        shaders: [],
      };
      canvasRegistry.set(canvas, entry);
      if (!canvas.getAttribute('data-yoink-canvas-id')) {
        canvas.setAttribute('data-yoink-canvas-id', entry.canvasId);
      }
    }
    return entry;
  }

  window.__yoinkGetCanvasMetadata = (canvas) => {
    return canvasRegistry.get(canvas) || null;
  };

  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(contextId, options) {
    let patchedOptions = options;
    const isWebGL = contextId === 'webgl' || contextId === 'webgl2' || contextId === 'experimental-webgl';
    if (isWebGL) {
      patchedOptions = Object.assign({}, options || {}, { preserveDrawingBuffer: true });
    }
    const ctx = origGetContext.call(this, contextId, patchedOptions);
    if (ctx) {
      const entry = ensureCanvasEntry(this);
      if (contextId === '2d') entry.contextType = '2d';
      else if (contextId === 'webgl2') entry.contextType = 'webgl2';
      else if (contextId === 'webgl' || contextId === 'experimental-webgl') entry.contextType = 'webgl';
      else if (contextId === 'bitmaprenderer') entry.contextType = 'bitmaprenderer';
      contextToCanvas.set(ctx, this);
    }
    return ctx;
  };

  function hookWebGLProto(Proto) {
    if (!Proto) return;
    const origCreateShader = Proto.createShader;
    const origShaderSource = Proto.shaderSource;

    Proto.createShader = function(type) {
      const shader = origCreateShader.call(this, type);
      if (shader) {
        const canvas = contextToCanvas.get(this) || this.canvas;
        if (canvas) {
          shaderToCanvas.set(shader, canvas);
        }
        let kind = 'unknown';
        if (type === this.VERTEX_SHADER || type === 0x8B31) kind = 'vertex';
        else if (type === this.FRAGMENT_SHADER || type === 0x8B30) kind = 'fragment';
        shaderToType.set(shader, kind);
      }
      return shader;
    };

    Proto.shaderSource = function(shader, source) {
      try {
        const canvas = shaderToCanvas.get(shader) || contextToCanvas.get(this) || this.canvas;
        if (canvas && typeof source === 'string') {
          const entry = ensureCanvasEntry(canvas);
          const kind = shaderToType.get(shader) || 'unknown';
          const already = entry.shaders.some((s) => s.type === kind && s.source === source);
          if (!already) {
            entry.shaders.push({ type: kind, source });
          }
        }
      } catch {
        // Ignore instrumentation errors
      }
      return origShaderSource.call(this, shader, source);
    };
  }

  hookWebGLProto(window.WebGLRenderingContext && window.WebGLRenderingContext.prototype);
  hookWebGLProto(window.WebGL2RenderingContext && window.WebGL2RenderingContext.prototype);
})();`;
