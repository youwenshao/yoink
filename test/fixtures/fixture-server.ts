import http from 'node:http';
import { PNG } from 'pngjs';

export interface FixtureServer {
  url: string;
  port: number;
  close: () => Promise<void>;
}

function makeFixturePngBuffer(): Buffer {
  const png = new PNG({ width: 320, height: 180 });
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const idx = (y * png.width + x) * 4;
      png.data[idx] = Math.round(45 + (x / png.width) * 140);
      png.data[idx + 1] = Math.round(70 + (y / png.height) * 120);
      png.data[idx + 2] = 220;
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

const SHARED_CSS = `
  @font-face {
    font-family: 'YoinkFixture Display';
    src: local('Arial');
    font-weight: 800;
    font-style: normal;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background-color: #f8fafc;
    color: #0f172a;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 16px;
    line-height: 24px;
  }
  .site-header {
    width: 100%;
    background-color: #ffffff;
    border-bottom: 1px solid #e2e8f0;
    padding: 16px 32px;
  }
  .container {
    max-width: 1120px;
    margin: 0 auto;
    width: 100%;
  }
  .nav-row {
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
  }
  .brand-title {
    font-size: 20px;
    line-height: 28px;
    font-weight: 700;
    color: #0f172a;
    text-decoration: none;
  }
  .nav-links {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 24px;
  }
  .nav-link {
    font-size: 14px;
    line-height: 20px;
    font-weight: 500;
    color: #475569;
    text-decoration: none;
  }
  .btn-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 12px 24px;
    border-radius: 8px;
    background-color: #4f46e5;
    color: #ffffff;
    font-size: 14px;
    line-height: 20px;
    font-weight: 600;
    border: none;
    cursor: pointer;
    text-decoration: none;
    box-shadow: 0 2px 6px rgba(79, 70, 229, 0.25);
    transition: background-color 180ms ease, transform 180ms ease;
  }
  .btn-primary:hover {
    background-color: #4338ca;
    transform: translateY(-2px);
  }
  .hero-section {
    padding: 64px 32px;
    background-color: #f8fafc;
  }
  .hero-inner {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 24px;
  }
  .hero-badge {
    display: inline-block;
    padding: 4px 12px;
    border-radius: 9999px;
    background-color: #e0e7ff;
    color: #4f46e5;
    font-size: 12px;
    line-height: 16px;
    font-weight: 600;
  }
  .hero-h1 {
    margin: 0;
    font-size: 48px;
    line-height: 56px;
    font-weight: 800;
    color: #0f172a;
    max-width: 760px;
  }
  .hero-sub {
    margin: 0;
    font-size: 18px;
    line-height: 28px;
    color: #475569;
    max-width: 640px;
  }
  .features-section {
    padding: 56px 32px;
    background-color: #ffffff;
    border-top: 1px solid #e2e8f0;
    border-bottom: 1px solid #e2e8f0;
  }
  .section-heading {
    margin: 0 0 8px 0;
    font-size: 32px;
    line-height: 40px;
    font-weight: 700;
    color: #0f172a;
  }
  .section-lead {
    margin: 0 0 32px 0;
    font-size: 16px;
    line-height: 24px;
    color: #475569;
  }
  .feature-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 24px;
  }
  .feature-card {
    background-color: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
    transition: box-shadow 200ms ease, border-color 200ms ease;
  }
  .feature-card:hover {
    border-color: #4f46e5;
    box-shadow: 0 8px 20px rgba(15, 23, 42, 0.12);
  }
  .card-icon {
    width: 32px;
    height: 32px;
    color: #4f46e5;
  }
  .card-badge {
    display: inline-block;
    align-self: flex-start;
    padding: 2px 8px;
    border-radius: 9999px;
    background-color: #cffafe;
    color: #0e7490;
    font-size: 12px;
    line-height: 16px;
    font-weight: 600;
  }
  .card-title {
    margin: 0;
    font-size: 20px;
    line-height: 28px;
    font-weight: 600;
    color: #0f172a;
  }
  .card-desc {
    margin: 0;
    font-size: 14px;
    line-height: 22px;
    color: #475569;
  }
  .canvas-section {
    padding: 56px 32px;
    background-color: #f8fafc;
  }
  .canvas-frame {
    width: 100%;
    height: 220px;
    border-radius: 12px;
    border: 1px solid #cbd5e1;
    display: block;
    background-color: #0f172a;
  }
  .lazy-section {
    padding: 48px 32px;
    background-color: #ffffff;
    border-top: 1px solid #e2e8f0;
  }
  .split-layout {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 32px;
    align-items: center;
  }
  .lazy-img {
    width: 100%;
    max-width: 320px;
    height: 180px;
    border-radius: 12px;
    display: block;
    object-fit: cover;
  }
  .site-footer {
    padding: 32px;
    background-color: #0f172a;
    color: #e2e8f0;
    font-size: 14px;
    line-height: 20px;
  }
  .pricing-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 24px;
  }
  .pricing-card {
    background-color: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  @media (max-width: 1024px) {
    .feature-grid, .pricing-grid {
      grid-template-columns: repeat(2, 1fr);
    }
    .split-layout {
      grid-template-columns: 1fr;
    }
    .hero-h1 {
      font-size: 36px;
      line-height: 44px;
    }
  }
  @media (max-width: 640px) {
    .site-header, .hero-section, .features-section, .canvas-section, .lazy-section, .site-footer {
      padding-left: 16px;
      padding-right: 16px;
    }
    .feature-grid, .pricing-grid {
      grid-template-columns: 1fr;
    }
    .nav-links {
      gap: 12px;
    }
    .hero-h1 {
      font-size: 30px;
      line-height: 36px;
    }
  }
`;

function renderHeader(): string {
  return `
  <header class="site-header navbar">
    <div class="container nav-row">
      <a class="brand-title" href="/">Aether Studio</a>
      <nav class="nav-links">
        <a class="nav-link" href="/">Overview</a>
        <a class="nav-link" href="/pricing">Pricing</a>
        <a class="nav-link" href="/docs">Docs</a>
        <a class="btn-primary" href="/pricing">Launch Console</a>
      </nav>
    </div>
  </header>`;
}

function renderFooter(): string {
  return `
  <footer class="site-footer footer">
    <div class="container">
      <p style="margin:0;color:#cbd5e1;">Copyright 2026 Aether Telemetry Systems. All rights reserved.</p>
    </div>
  </footer>`;
}

function renderIconSvg(color = '#4f46e5'): string {
  return `<svg class="card-icon" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" width="32" height="32"><rect x="3" y="3" width="18" height="18" rx="4"></rect><path d="M8 12h8M12 8v8"></path></svg>`;
}

function renderHomePage(): string {
  const cards = [
    {
      title: 'Sub-millisecond Pipelines',
      desc: 'Deterministic stream routing with zero allocation overhead across regional edge clusters.',
      badge: 'Core',
    },
    {
      title: 'Topology Awareness',
      desc: 'Automatic dependency graph inference keeps multi-region state synchronized without locks.',
      badge: null,
    },
    {
      title: 'Cryptographic Audit Trails',
      desc: 'Every payload transition receives a verifiable content digest and tamper-evident receipt.',
      badge: null,
    },
    {
      title: 'Adaptive Load Shedding',
      desc: 'Backpressure heuristics preserve tail latency budgets under sudden burst traffic.',
      badge: 'New',
    },
    {
      title: 'Schema Evolution Gates',
      desc: 'Catch breaking payload contract regressions in pre-flight checks before rollout.',
      badge: null,
    },
    {
      title: 'Zero-Copy Snapshots',
      desc: 'Instant state forks accelerate staging replay and differential verification workflows.',
      badge: null,
    },
  ];

  const cardHtml = cards
    .map(
      (c) => `
      <article class="feature-card card">
        ${renderIconSvg()}
        ${c.badge ? `<span class="card-badge badge">${c.badge}</span>` : ''}
        <h3 class="card-title title">${c.title}</h3>
        <p class="card-desc description">${c.desc}</p>
      </article>`,
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Aether Studio — Distributed Signal Architecture</title>
  <style>${SHARED_CSS}</style>
</head>
<body>
  ${renderHeader()}
  <section class="hero-section hero">
    <div class="container hero-inner">
      <span id="waapi-pulse-badge" class="hero-badge badge">Release 4.2 Telemetry Engine</span>
      <h1 class="hero-h1" style="font-family:'YoinkFixture Display', Fraunces, Georgia, serif;">Observability infrastructure engineered for high-frequency workloads</h1>
      <p class="hero-sub">Inspect live execution graphs, trace cross-region queues, and replay deterministic snapshots from one unified studio.</p>
      <div style="display:flex;gap:16px;align-items:center;">
        <a class="btn-primary" href="/pricing">Start Free Trial</a>
        <a class="nav-link" href="/docs">Read Specification</a>
      </div>
    </div>
  </section>

  <section class="features-section features">
    <div class="container">
      <h2 class="section-heading">Composable Building Blocks</h2>
      <p class="section-lead">Six modular primitives covering ingestion, verification, and replay.</p>
      <div class="feature-grid grid">
        ${cardHtml}
      </div>
    </div>
  </section>

  <section class="canvas-section canvas shader">
    <div class="container">
      <h2 class="section-heading">Live WebGL2 Shader Stage</h2>
      <p class="section-lead">Real-time GPU surface rendered with custom vertex and fragment GLSL programs.</p>
      <canvas id="gl-stage" class="canvas-frame" width="960" height="220"></canvas>
    </div>
  </section>

  <section id="lazy-reveal-section" class="lazy-section split" data-lazy-revealed="false">
    <div class="container split-layout">
      <div>
        <h2 class="section-heading">Deferred Telemetry Replay</h2>
        <p class="section-lead">This section activates via IntersectionObserver and loads deferred visual media.</p>
        <p id="lazy-status-copy" class="card-desc">Waiting for viewport intersection...</p>
      </div>
      <div>
        <img class="lazy-img" loading="lazy" src="/assets/hero-diagram.png" alt="Telemetry architecture diagram" width="320" height="180" />
      </div>
    </div>
  </section>

  ${renderFooter()}

  <script src="/assets/gsap.min.js"></script>
  <script>
    window.gsap = window.gsap || { version: '3.12.5' };
    window.Lenis = window.Lenis || function Lenis() {};

    // 1. Web Animations API active animation
    const badge = document.getElementById('waapi-pulse-badge');
    if (badge && badge.animate) {
      badge.animate(
        [
          { transform: 'scale(1)', opacity: 1 },
          { transform: 'scale(1.03)', opacity: 0.88 },
          { transform: 'scale(1)', opacity: 1 }
        ],
        { duration: 2400, iterations: Infinity, easing: 'ease-in-out' }
      );
    }

    // 2. WebGL2 Shader Stage
    const canvas = document.getElementById('gl-stage');
    if (canvas) {
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (gl) {
        const vsSrc = \`attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}\`;
        const fsSrc = \`precision mediump float;
varying vec2 vUv;
void main() {
  vec3 colA = vec3(0.31, 0.27, 0.90);
  vec3 colB = vec3(0.02, 0.71, 0.83);
  vec3 col = mix(colA, colB, vUv.x * 0.7 + vUv.y * 0.3);
  gl_FragColor = vec4(col, 1.0);
}\`;
        const compile = (type, src) => {
          const s = gl.createShader(type);
          gl.shaderSource(s, src);
          gl.compileShader(s);
          return s;
        };
        const prog = gl.createProgram();
        gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
        gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
        gl.linkProgram(prog);
        gl.useProgram(prog);

        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.9, -0.8, 0.9, -0.8, 0.0, 0.85]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(prog, 'aPos');
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

        gl.clearColor(0.06, 0.09, 0.16, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }

    // 3. IntersectionObserver gated section
    const lazyTarget = document.getElementById('lazy-reveal-section');
    const lazyCopy = document.getElementById('lazy-status-copy');
    if (lazyTarget && 'IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            lazyTarget.setAttribute('data-lazy-revealed', 'true');
            if (lazyCopy) {
              lazyCopy.textContent = 'Viewport intersection confirmed: deferred telemetry graph hydrated.';
            }
            io.disconnect();
          }
        }
      });
      io.observe(lazyTarget);
    }
  </script>
</body>
</html>`;
}

function renderPricingPage(): string {
  const tiers = [
    { name: 'Starter Tier', price: '$29/mo', desc: 'Single workspace with 10M daily signal events and 7-day snapshot retention.' },
    { name: 'Growth Tier', price: '$99/mo', desc: 'Multi-region routing with 100M daily events, custom alerts, and 30-day retention.' },
    { name: 'Enterprise Tier', price: '$349/mo', desc: 'Dedicated clusters, hardware-isolated storage, and 365-day replay audit logs.' },
  ];
  const tiersHtml = tiers
    .map(
      (t) => `
      <article class="pricing-card card pricing tier">
        <h3 class="card-title title">${t.name}</h3>
        <div style="font-size:32px;line-height:40px;font-weight:700;color:#4f46e5;">${t.price}</div>
        <p class="card-desc description">${t.desc}</p>
        <a class="btn-primary" href="/docs">Select Plan</a>
      </article>`,
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Pricing — Aether Studio</title>
  <style>${SHARED_CSS}</style>
</head>
<body>
  ${renderHeader()}
  <section class="hero-section">
    <div class="container hero-inner">
      <h1 class="hero-h1">Predictable Cluster Pricing</h1>
      <p class="hero-sub">Scale signal ingestion cleanly with consistent per-tier guarantees.</p>
    </div>
  </section>
  <section class="features-section pricing">
    <div class="container">
      <div class="pricing-grid grid">
        ${tiersHtml}
      </div>
    </div>
  </section>
  ${renderFooter()}
</body>
</html>`;
}

function renderDocsPage(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Docs — Aether Studio</title>
  <style>${SHARED_CSS}</style>
</head>
<body>
  ${renderHeader()}
  <section class="hero-section">
    <div class="container hero-inner">
      <h1 class="hero-h1">Protocol Specification</h1>
      <p class="hero-sub">Reference architecture for stream ingestion, schema verification, and edge replay.</p>
      <pre style="background:#0f172a;color:#e2e8f0;padding:16px;border-radius:8px;font-family:ui-monospace,Menlo,monospace;font-size:14px;line-height:20px;">aether stream --region us-west --verify strict</pre>
    </div>
  </section>
  ${renderFooter()}
</body>
</html>`;
}

export async function startFixtureServer(): Promise<FixtureServer> {
  const pngBuffer = makeFixturePngBuffer();

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname === '/assets/hero-diagram.png') {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': pngBuffer.length });
      res.end(pngBuffer);
      return;
    }
    if (reqUrl.pathname === '/assets/gsap.min.js') {
      const body = 'window.gsap = window.gsap || { version: "3.12.5" };';
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(body);
      return;
    }
    if (reqUrl.pathname === '/pricing') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderPricingPage());
      return;
    }
    if (reqUrl.pathname === '/docs') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderDocsPage());
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderHomePage());
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}
