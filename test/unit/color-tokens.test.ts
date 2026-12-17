import { describe, expect, it } from 'vitest';
import { extractColorTokens, wcagContrastRatio } from '../../src/stages/distill/color-tokens.js';
import { makeNode } from '../fixtures/mock-ir.js';

describe('color-tokens distillation', () => {
  it('clusters perceptual colors, infers semantic roles, and computes WCAG contrast pairs', () => {
    const root = makeNode(
      {
        id: 'n1',
        tag: 'body',
        rect: { x: 0, y: 0, width: 1440, height: 1200 },
        children: [
          makeNode(
            {
              id: 'n2',
              tag: 'div',
              rect: { x: 100, y: 100, width: 600, height: 300 },
              children: [
                makeNode(
                  {
                    id: 'n3',
                    tag: 'h1',
                    directText: 'Primary Heading Copy',
                    rect: { x: 120, y: 120, width: 500, height: 50 },
                  },
                  { color: 'rgb(15, 23, 42)', fontSize: '40px' },
                ),
                makeNode(
                  {
                    id: 'n4',
                    tag: 'p',
                    directText: 'Secondary descriptive paragraph explaining the architecture.',
                    rect: { x: 120, y: 180, width: 500, height: 40 },
                  },
                  { color: 'rgb(71, 85, 105)', fontSize: '16px' },
                ),
                makeNode(
                  {
                    id: 'n5',
                    tag: 'button',
                    directText: 'Get Started',
                    rect: { x: 120, y: 240, width: 140, height: 44 },
                  },
                  {
                    backgroundColor: 'rgb(79, 70, 229)',
                    color: 'rgb(255, 255, 255)',
                    cursor: 'pointer',
                  },
                ),
                // Near-duplicate brand color within perceptual deltaE threshold
                makeNode(
                  {
                    id: 'n6',
                    tag: 'a',
                    directText: 'Learn More',
                    rect: { x: 280, y: 240, width: 120, height: 44 },
                  },
                  {
                    backgroundColor: 'rgb(81, 72, 231)',
                    color: 'rgb(255, 255, 255)',
                    cursor: 'pointer',
                  },
                ),
              ],
            },
            {
              backgroundColor: 'rgb(255, 255, 255)',
              borderTopWidth: '1px',
              borderTopStyle: 'solid',
              borderTopColor: 'rgb(226, 232, 240)',
            },
          ),
        ],
      },
      { backgroundColor: 'rgb(248, 250, 252)' },
    );

    const palette = extractColorTokens([root]);
    expect(palette.themePolarity).toBe('light');
    expect(palette.byRole['surface.canvas']?.hex).toBe('#f8fafc');
    expect(palette.byRole['surface.elevated']?.hex).toBe('#ffffff');
    expect(palette.byRole['text.primary']?.hex).toBe('#0f172a');
    expect(palette.byRole['text.secondary']?.hex).toBe('#475569');
    expect(palette.byRole['brand.primary']?.hex).toBe('#4f46e5');
    expect(palette.byRole['border.subtle']?.hex).toBe('#e2e8f0');

    // Near-duplicate #5148e7 should cluster into #4f46e5 rather than spawning a second brand token
    expect(palette.byRole['brand.primary']?.usageCount).toBe(2);

    const pair = palette.contrastPairs.find(
      (p) => p.foregroundRole === 'text.primary' && p.backgroundRole === 'surface.canvas',
    );
    expect(pair).toBeDefined();
    expect(pair!.aaNormal).toBe(true);
    expect(pair!.ratio).toBeGreaterThan(10);
  });

  it('computes exact WCAG 2.1 contrast ratio for black on white', () => {
    const ratio = wcagContrastRatio({ r: 0, g: 0, b: 0, a: 1 }, { r: 255, g: 255, b: 255, a: 1 });
    expect(ratio).toBe(21);
  });
});
