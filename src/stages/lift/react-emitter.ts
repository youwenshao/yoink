import type { ComponentDefinition, DistilledSite, PageBand } from '../../types/distill.js';
import type { CanvasCapture, ComputedNode } from '../../types/ir.js';
import type { GeneratedFile, SemanticNamingSuggestion } from '../../types/lift.js';
import { generateNeutralPlaceholder } from './neutralizer.js';
import { mapNodeToTailwindClasses } from './tailwind-mapper.js';

function sanitizeIdentifier(raw: string, fallback = 'Component'): string {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9]+(.)/g, (_, ch: string) => ch.toUpperCase())
    .replace(/[^a-zA-Z0-9]/g, '');
  if (!cleaned) return fallback;
  const pascal = cleaned[0].toUpperCase() + cleaned.slice(1);
  return /^[A-Z]/.test(pascal) ? pascal : `${fallback}${pascal}`;
}

function sanitizePropName(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, '');
  if (!cleaned) return 'slot';
  return /^[a-zA-Z_]/.test(cleaned) ? cleaned : `slot${cleaned}`;
}

function emitTokensCss(distilled: DistilledSite): string {
  const { tokens } = distilled;
  const lines: string[] = [
    '/* Auto-generated design tokens distilled from live computed styles */',
    ':root {',
  ];

  for (const c of tokens.palette.tokens) {
    lines.push(`  ${c.cssVar}: ${c.hex};`);
  }
  lines.push(`  --font-sans: ${tokens.typography.fontFamilies.sans};`);
  if (tokens.typography.fontFamilies.serif) {
    lines.push(`  --font-serif: ${tokens.typography.fontFamilies.serif};`);
  }
  if (tokens.typography.fontFamilies.mono) {
    lines.push(`  --font-mono: ${tokens.typography.fontFamilies.mono};`);
  }
  for (const t of tokens.typography.styles) {
    lines.push(`  ${t.cssVarPrefix}-size: ${t.fontSizePx}px;`);
    lines.push(`  ${t.cssVarPrefix}-line-height: ${t.lineHeightPx}px;`);
    lines.push(`  ${t.cssVarPrefix}-weight: ${t.fontWeight};`);
  }
  for (const s of tokens.spacing.scale) {
    lines.push(`  ${s.cssVar}: ${s.px}px;`);
  }
  for (const r of tokens.radii.tokens) {
    lines.push(`  ${r.cssVar}: ${r.cssValue};`);
  }
  for (const sh of tokens.shadows.tokens) {
    lines.push(`  ${sh.cssVar}: ${sh.cssValue};`);
  }
  lines.push('}');
  lines.push('');

  // Emit WAAPI-extracted keyframe animations cleanly
  for (const m of tokens.motion.tokens) {
    if (m.kind === 'keyframe' && m.keyframes && m.keyframes.length >= 2) {
      const safeName = m.name.replace(/[^a-zA-Z0-9_-]/g, '-');
      lines.push(`@keyframes ${safeName} {`);
      m.keyframes.forEach((kf, idx) => {
        const offset = typeof kf.offset === 'number' ? Math.round(kf.offset * 100) : Math.round((idx / (m.keyframes!.length - 1)) * 100);
        const decls = Object.entries(kf)
          .filter(([k]) => k !== 'offset' && k !== 'easing')
          .map(([k, v]) => {
            const kebab = k.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
            return `    ${kebab}: ${v};`;
          })
          .join('\n');
        lines.push(`  ${offset}% {\n${decls}\n  }`);
      });
      lines.push('}');
      lines.push('');
    }
  }

  return lines.join('\n');
}

function emitTailwindConfig(distilled: DistilledSite): string {
  const colorsObj: Record<string, string> = {};
  for (const c of distilled.tokens.palette.tokens) {
    const key = c.role.replace(/\./g, '-');
    colorsObj[key] = `var(${c.cssVar})`;
  }

  const radiiObj: Record<string, string> = {};
  for (const r of distilled.tokens.radii.tokens) {
    radiiObj[r.name] = `var(${r.cssVar})`;
  }

  const shadowsObj: Record<string, string> = {};
  for (const s of distilled.tokens.shadows.tokens) {
    shadowsObj[s.name] = `var(${s.cssVar})`;
  }

  return `/** Distilled Tailwind theme configuration */
export default {
  theme: {
    extend: {
      colors: ${JSON.stringify(colorsObj, null, 6).replace(/^/gm, '      ').trimStart()},
      borderRadius: ${JSON.stringify(radiiObj, null, 6).replace(/^/gm, '      ').trimStart()},
      boxShadow: ${JSON.stringify(shadowsObj, null, 6).replace(/^/gm, '      ').trimStart()},
      fontFamily: {
        sans: ['var(--font-sans)'],
        mono: ['var(--font-mono)', 'monospace'],
      },
    },
  },
};
`;
}

function emitMediaPlaceholderComponent(): string {
  return `import React from 'react';

export interface MediaPlaceholderProps {
  aspectRatio?: number;
  label?: string;
  className?: string;
}

export const MediaPlaceholder: React.FC<MediaPlaceholderProps> = ({
  aspectRatio = 1.5,
  label = 'Media Slot',
  className = '',
}) => {
  return (
    <div
      className={\`relative overflow-hidden rounded-lg bg-surface-muted border border-border-subtle flex items-center justify-center \${className}\`}
      style={{ aspectRatio: String(aspectRatio) }}
      aria-label={label}
    >
      <svg
        viewBox="0 0 120 80"
        className="w-full h-full opacity-35"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <rect x="0" y="0" width="120" height="80" fill="currentColor" fillOpacity="0.06" />
        <line x1="0" y1="0" x2="120" y2="80" stroke="currentColor" strokeWidth="0.75" />
        <line x1="120" y1="0" x2="0" y2="80" stroke="currentColor" strokeWidth="0.75" />
      </svg>
    </div>
  );
};
`;
}

function emitCanvasStageComponent(): string {
  return `import React from 'react';

export interface CanvasStageProps {
  stageId: string;
  contextType: '2d' | 'webgl' | 'webgl2' | 'bitmaprenderer' | 'unknown';
  aspectRatio?: number;
  shaderFiles?: string[];
  className?: string;
}

/**
 * Honest structural placeholder for Canvas / WebGL rendering targets.
 * Preserves aspect ratio and links extracted GLSL shader sources instead of
 * fabricating fake DOM nodes.
 */
export const CanvasStage: React.FC<CanvasStageProps> = ({
  stageId,
  contextType,
  aspectRatio = 16 / 9,
  shaderFiles = [],
  className = '',
}) => {
  return (
    <div
      data-canvas-stage={stageId}
      data-context-type={contextType}
      className={\`relative w-full overflow-hidden rounded-xl border border-border-subtle bg-surface-elevated flex flex-col items-center justify-center p-6 \${className}\`}
      style={{ aspectRatio: String(aspectRatio) }}
    >
      <span className="text-xs font-mono text-text-muted uppercase tracking-wider">
        Interactive {contextType.toUpperCase()} Stage
      </span>
      {shaderFiles.length > 0 && (
        <span className="mt-1 text-xs text-text-secondary">
          Shaders: {shaderFiles.join(', ')}
        </span>
      )}
    </div>
  );
};
`;
}

function emitComponentTsx(
  comp: ComponentDefinition,
  resolvedName: string,
  distilled: DistilledSite,
  shaderFilesByCanvas: Record<string, string[]>,
): string {
  const safeName = sanitizeIdentifier(resolvedName, 'Component');
  const propsEntries = comp.slots.map((slot, idx) => {
    const propName = sanitizePropName(slot.name);
    if (slot.kind === 'media') {
      return { propName, type: 'string', defaultVal: JSON.stringify(`Media Slot ${idx + 1}`), slot };
    }
    if (slot.kind === 'icon') {
      return { propName, type: 'React.ReactNode', defaultVal: 'undefined', slot };
    }
    if (slot.kind === 'canvas') {
      return { propName, type: 'string', defaultVal: JSON.stringify(slot.name), slot };
    }
    const phKind =
      slot.kind === 'badge'
        ? 'badge'
        : slot.kind === 'action'
          ? 'action'
          : slot.name.startsWith('title')
            ? 'title'
            : slot.name.startsWith('description')
              ? 'description'
              : 'label';
    const placeholder = generateNeutralPlaceholder(
      phKind,
      slot.sampleWordCount ?? 3,
      slot.sampleLengthChars ?? 24,
      idx + comp.name.length,
    );
    return { propName, type: 'string', defaultVal: JSON.stringify(placeholder), slot };
  });

  const needsMedia = comp.slots.some((s) => s.kind === 'media');
  const needsCanvas = comp.slots.some((s) => s.kind === 'canvas');

  const imports: string[] = ["import React from 'react';"];
  if (needsMedia) imports.push("import { MediaPlaceholder } from './MediaPlaceholder';");
  if (needsCanvas) imports.push("import { CanvasStage } from './CanvasStage';");

  const interfaceLines = propsEntries.map(
    (p) => `  ${p.propName}?: ${p.type};`,
  );
  interfaceLines.push('  className?: string;');

  const destructured = propsEntries
    .map((p) => (p.defaultVal === 'undefined' ? p.propName : `${p.propName} = ${p.defaultVal}`))
    .concat('className = ""');

  const rootTw = mapNodeToTailwindClasses(comp.canonicalNode, distilled.tokens, comp.interactionStates);

  // Build JSX body matching slots in structural order
  const jsxChildren: string[] = [];
  for (const entry of propsEntries) {
    const { slot, propName } = entry;
    const renderLine = (() => {
      if (slot.kind === 'canvas') {
        const shaderList = shaderFilesByCanvas[slot.name] || [];
        return `<CanvasStage stageId={${propName}} contextType="webgl2" aspectRatio={${slot.aspectRatio ?? 1.78}} shaderFiles={${JSON.stringify(shaderList)}} />`;
      }
      if (slot.kind === 'media') {
        return `<MediaPlaceholder aspectRatio={${slot.aspectRatio ?? 1.5}} label={${propName}} />`;
      }
      if (slot.kind === 'icon') {
        return `{${propName} ?? (\n        <svg viewBox="0 0 24 24" className="w-6 h-6 text-brand-primary" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">\n          <rect x="4" y="4" width="16" height="16" rx="4" />\n        </svg>\n      )}`;
      }
      if (slot.kind === 'badge') {
        return `<span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-surface-muted text-brand-primary">{${propName}}</span>`;
      }
      if (slot.kind === 'action') {
        return `<button type="button" className="inline-flex items-center justify-center px-4 py-2 rounded-lg text-sm font-medium bg-brand-primary text-text-inverse transition-all hover:opacity-90">{${propName}}</button>`;
      }
      if (slot.name.startsWith('title')) {
        return `<h3 className="text-lg font-semibold text-text-primary">{${propName}}</h3>`;
      }
      if (slot.name.startsWith('description')) {
        return `<p className="text-sm text-text-secondary leading-relaxed">{${propName}}</p>`;
      }
      return `<span className="text-sm text-text-primary">{${propName}}</span>`;
    })();

    if (!slot.required) {
      jsxChildren.push(`      {${propName} && ${renderLine}}`);
    } else {
      jsxChildren.push(`      ${renderLine}`);
    }
  }

  return `${imports.join('\n')}

export interface ${safeName}Props {
${interfaceLines.join('\n')}
}

export const ${safeName}: React.FC<${safeName}Props> = ({
  ${destructured.join(',\n  ')},
}) => {
  return (
    <div className={\`${rootTw} \${className}\`}>
${jsxChildren.join('\n')}
    </div>
  );
};
`;
}

function emitBandSectionJsx(
  band: PageBand,
  bandRole: string,
  bandIdx: number,
  compByInstanceId: Map<string, { compName: string; comp: ComponentDefinition; instanceIdx: number }>,
  canvases: CanvasCapture[],
  shaderFilesByCanvasId: Record<string, string[]>,
): string {
  const layoutClass =
    band.layoutKind === 'grid'
      ? `grid grid-cols-1 md:grid-cols-2 lg:grid-cols-${Math.min(4, Math.max(2, band.columnCount))} gap-6`
      : band.layoutKind === 'split'
        ? 'grid grid-cols-1 lg:grid-cols-2 gap-8 items-center'
        : band.layoutKind === 'nav-bar'
          ? 'flex items-center justify-between gap-4 py-4'
          : 'flex flex-col gap-6';

  const renderedInstances: string[] = [];
  for (const instId of band.componentInstanceIds) {
    const info = compByInstanceId.get(instId);
    if (!info) continue;
    const compName = sanitizeIdentifier(info.compName);
    const propsCode = info.comp.slots
      .map((slot, sIdx) => {
        const propName = sanitizePropName(slot.name);
        if (slot.kind === 'icon' || slot.kind === 'media' || slot.kind === 'canvas') return null;
        const inst = info.comp.instances[info.instanceIdx];
        if (!slot.required && inst && !inst.presentOptionalSlots.includes(slot.name)) {
          return `${propName}={undefined}`;
        }
        const phKind =
          slot.kind === 'badge'
            ? 'badge'
            : slot.kind === 'action'
              ? 'action'
              : slot.name.startsWith('title')
                ? 'title'
                : slot.name.startsWith('description')
                  ? 'description'
                  : 'label';
        const val = generateNeutralPlaceholder(
          phKind,
          slot.sampleWordCount ?? 3,
          slot.sampleLengthChars ?? 22,
          bandIdx * 17 + info.instanceIdx * 7 + sIdx,
        );
        return `${propName}=${JSON.stringify(val)}`;
      })
      .filter(Boolean)
      .join(' ');
    renderedInstances.push(`          <${compName} ${propsCode} />`);
  }

  let bodyContent = renderedInstances.join('\n');
  if (!bodyContent) {
    if (bandRole === 'header') {
      const brandLabel = generateNeutralPlaceholder('brand', 2, 16, 1);
      const navA = generateNeutralPlaceholder('label', 1, 8, 2);
      const navB = generateNeutralPlaceholder('label', 1, 8, 3);
      const cta = generateNeutralPlaceholder('action', 2, 12, 4);
      bodyContent = `          <span className="text-lg font-bold text-text-primary">${brandLabel}</span>
          <nav className="flex items-center gap-6 text-sm text-text-secondary">
            <span>${navA}</span>
            <span>${navB}</span>
            <button type="button" className="px-4 py-2 rounded-lg bg-brand-primary text-text-inverse font-medium">${cta}</button>
          </nav>`;
    } else if (bandRole === 'hero') {
      const heading = generateNeutralPlaceholder('title', 6, 42, 10);
      const sub = generateNeutralPlaceholder('description', 14, 96, 11);
      const cta = generateNeutralPlaceholder('action', 2, 14, 12);
      bodyContent = `          <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-text-primary">${heading}</h1>
          <p className="max-w-2xl text-lg text-text-secondary">${sub}</p>
          <div className="flex items-center gap-4">
            <button type="button" className="px-6 py-3 rounded-lg bg-brand-primary text-text-inverse font-semibold">${cta}</button>
          </div>`;
    } else if (bandRole === 'canvas-showcase' || band.hasCanvas) {
      const c = canvases[0];
      const aspect = c && c.height > 0 ? Math.round((c.width / c.height) * 100) / 100 : 1.78;
      const shaders = c ? shaderFilesByCanvasId[c.canvasId] || [] : [];
      bodyContent = `          <CanvasStage stageId="${c?.canvasId ?? 'stage-1'}" contextType="${c?.contextType ?? 'webgl2'}" aspectRatio={${aspect}} shaderFiles={${JSON.stringify(shaders)}} />`;
    } else if (bandRole === 'footer') {
      const note = generateNeutralPlaceholder('label', 4, 28, 30);
      bodyContent = `          <p className="text-sm text-text-muted">${note}</p>`;
    } else {
      const title = generateNeutralPlaceholder('title', 4, 28, 20 + bandIdx);
      const desc = generateNeutralPlaceholder('description', 12, 80, 21 + bandIdx);
      bodyContent = `          <h2 className="text-2xl font-semibold text-text-primary">${title}</h2>
          <p className="text-base text-text-secondary">${desc}</p>`;
    }
  }

  const Tag = bandRole === 'header' ? 'header' : bandRole === 'footer' ? 'footer' : 'section';
  return `      <${Tag} data-band="${bandRole}" className="w-full py-12 px-6">
        <div className="max-w-6xl mx-auto ${layoutClass}">
${bodyContent}
        </div>
      </${Tag}>`;
}

export function emitReactSkeleton(
  distilled: DistilledSite,
  semantics: SemanticNamingSuggestion,
  canvases: CanvasCapture[] = [],
): GeneratedFile[] {
  const files: GeneratedFile[] = [];

  // 1. tokens.css & tailwind.config.ts
  files.push({
    path: 'tokens.css',
    kind: 'css',
    content: emitTokensCss(distilled),
  });
  files.push({
    path: 'tailwind.config.ts',
    kind: 'ts',
    content: emitTailwindConfig(distilled),
  });

  // 2. Extracted GLSL shader files for Canvas/WebGL targets
  const shaderFilesByCanvasId: Record<string, string[]> = {};
  for (const canvas of canvases) {
    const paths: string[] = [];
    canvas.shaders.forEach((sh, idx) => {
      const ext = sh.type === 'vertex' ? 'vert.glsl' : sh.type === 'fragment' ? 'frag.glsl' : `${idx}.glsl`;
      const relPath = `shaders/${canvas.canvasId}.${ext}`;
      paths.push(relPath);
      files.push({
        path: relPath,
        kind: 'glsl',
        content: sh.source,
      });
    });
    shaderFilesByCanvasId[canvas.canvasId] = paths;
  }

  // 3. Shared structural primitives
  files.push({
    path: 'components/MediaPlaceholder.tsx',
    kind: 'tsx',
    content: emitMediaPlaceholderComponent(),
  });
  files.push({
    path: 'components/CanvasStage.tsx',
    kind: 'tsx',
    content: emitCanvasStageComponent(),
  });

  // 4. Detected components
  const compByInstanceId = new Map<
    string,
    { compName: string; comp: ComponentDefinition; instanceIdx: number }
  >();
  const emittedCompNames = new Set<string>();
  const componentImports: string[] = [];

  for (const comp of distilled.inventory.components) {
    const suggested = semantics.componentNames[comp.id] || comp.name;
    let compName = sanitizeIdentifier(suggested, 'Component');
    if (compName === 'MediaPlaceholder' || compName === 'CanvasStage') {
      compName = `${compName}Block`;
    }
    let counter = 2;
    while (emittedCompNames.has(compName)) {
      compName = `${sanitizeIdentifier(suggested, 'Component')}${counter++}`;
    }
    emittedCompNames.add(compName);

    comp.instances.forEach((inst, idx) => {
      compByInstanceId.set(inst.id, { compName, comp, instanceIdx: idx });
    });

    files.push({
      path: `components/${compName}.tsx`,
      kind: 'tsx',
      content: emitComponentTsx(comp, compName, distilled, shaderFilesByCanvasId),
    });
    componentImports.push(`import { ${compName} } from './components/${compName}';`);
  }

  // 5. PageSkeleton.tsx
  const usedCanvasStageInBands = distilled.blueprint.bands.some(
    (b) => (semantics.bandRoles[b.id] || b.role) === 'canvas-showcase' || b.hasCanvas,
  );
  const pageImports = ["import React from 'react';", ...componentImports];
  if (usedCanvasStageInBands) {
    pageImports.push("import { CanvasStage } from './components/CanvasStage';");
  }

  const bandSections = distilled.blueprint.bands
    .map((band, idx) => {
      const role = semantics.bandRoles[band.id] || band.role;
      return emitBandSectionJsx(
        band,
        role,
        idx,
        compByInstanceId,
        canvases,
        shaderFilesByCanvasId,
      );
    })
    .join('\n');

  files.push({
    path: 'PageSkeleton.tsx',
    kind: 'tsx',
    content: `${pageImports.join('\n')}

export const PageSkeleton: React.FC = () => {
  return (
    <main className="min-h-screen w-full bg-surface-canvas text-text-primary font-sans">
${bandSections}
    </main>
  );
};

export default PageSkeleton;
`,
  });

  // 6. Annotated blueprint JSON & SVG
  const cleanBlueprint = {
    viewportWidth: distilled.blueprint.viewportWidth,
    pageHeight: distilled.blueprint.pageHeight,
    multimodalAgreement: distilled.blueprint.multimodalAgreement,
    bands: distilled.blueprint.bands.map((b) => ({
      id: b.id,
      index: b.index,
      role: semantics.bandRoles[b.id] || b.role,
      rect: b.rect,
      layoutKind: b.layoutKind,
      columnCount: b.columnCount,
      hasCanvas: b.hasCanvas,
    })),
  };
  files.push({
    path: 'blueprint.json',
    kind: 'json',
    content: JSON.stringify(cleanBlueprint, null, 2),
  });
  files.push({
    path: 'blueprint.svg',
    kind: 'svg',
    content: distilled.blueprint.annotatedSvg,
  });

  return files;
}
