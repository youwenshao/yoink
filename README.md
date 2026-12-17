# yoink

An intent-first website inspiration engine for AI coding agents.

`yoink` treats a URL as an intermediate representation and the headless browser as the decompiler. Instead of copying source markup, stylesheets, or copyrighted copy/assets, it captures the hydrated live DOM, distills its design grammar into machine-readable tokens and isomorphic components, regenerates a content-neutralized React + Tailwind skeleton and a clean hermetic internal snapshot, and closes the loop with pixel-level (SSIM) and bounding-box (IoU) differential verification.

## Pipeline Architecture

```
capture (Chromium/CDP) ─▶ normalize (SHA-256 assets) ─▶ distill (tokens, blueprint, components)
                                                                 │
                                                                 ▼
verify (hermetic render, SSIM + box IoU diff) ◀───────▶ lift (React/Tailwind + regenerated snapshot)
```

Each stage is independently callable via both TypeScript API (`src/index.ts`) and CLI (`yoink`):

1. **Capture** (`yoink capture <url>`):
   - Stabilization-aware capture (CDP network inflight tracking + `MutationObserver` quiet window + `document.fonts.ready` + 2× `rAF`).
   - Virtualization & lazy-load defeat (`IntersectionObserver` wrapper + `__yoinkForceIntersect()`, `loading="lazy"` override, tiled scrolling).
   - Interaction state deltas (`:hover`, `:focus`, `:active`, disclosure triggers) via CDP `CSS.forcePseudoState`.
   - Web Animations API (`document.getAnimations()`) resolved keyframes.
   - Honest Canvas/WebGL capture: injects `preserveDrawingBuffer: true` and records compiled vertex/fragment GLSL shader sources + multi-frame canvas samples.
2. **Normalize** (`yoink normalize <capture.json>`):
   - SHA-256 content-addressed `AssetManifest` with deduplication and data-URI inlining.
   - Color normalization to RGBA, hex, and perceptual OKLCH; numeric `px` style normalization; invisible/zero-area leaf pruning.
3. **Distill** (`yoink distill <normalized.json>`):
   - Perceptual OKLab clustering + semantic palette role inference + WCAG 2.1 contrast pairs.
   - Modular type-scale ratio fitting + semantic typography roles.
   - Spacing grid quantum detection (4px/8px), radii, shadows, and motion vocabulary.
   - Multi-page token consistency scoring across crawled pages.
   - Multimodal layout segmentation fusing PNG scanlines with DOM landmarks -> `blueprint.json` & `blueprint.svg`.
   - Bottom-up DOM subtree isomorphism clustering -> `ComponentInventory` with typed prop slots & state deltas.
4. **Lift** (`yoink lift <distilled.json> <normalized.json>`):
   - Pluggable `LifterLLMProvider` (`DeterministicLifterProvider` zero-key default, plus optional `GeminiLifterProvider` / `OpenAILifterProvider`).
   - Emits a content-neutralized React + TypeScript + Tailwind skeleton (`skeleton/`) gated by `auditNeutralization()` (0 verbatim 3-gram overlaps, 0 external URL leaks, 0 binary asset leaks).
   - Emits a 100% regenerated clean HTML+CSS internal verification snapshot (`internal-snapshot/index.html`) — never lifting source HTML, stylesheets, or scripts.
5. **Verify** (`yoink verify <snapshot.html> <distilled.json> <normalized.json>`):
   - Renders the internal snapshot in a strictly hermetic Chromium context (blocking & logging any external requests).
   - Computes windowed SSIM (Wang et al. 2004) + `[data-yoink-id]` bounding-box IoU across breakpoints (`desktop`, `tablet`, `mobile`).
   - Feeds divergences back into `CalibrationPatchMap` and iterates until converged.

## Usage

```bash
pnpm install
pnpm run build

# Full end-to-end pipeline
node dist/cli.js run https://example.com -o ./out

# Run tests
pnpm test
```
