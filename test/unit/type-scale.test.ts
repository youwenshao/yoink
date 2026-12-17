import { describe, expect, it } from 'vitest';
import { extractTypeScale } from '../../src/stages/distill/type-scale.js';
import { makeNode } from '../fixtures/mock-ir.js';

describe('type-scale distillation', () => {
  it('fits modular scale ratio and assigns semantic typography roles', () => {
    const root = makeNode({
      id: 'b',
      tag: 'body',
      children: [
        makeNode({ id: 't1', tag: 'h1', directText: 'Display Hero Heading' }, { fontSize: '48px', fontWeight: '800', lineHeight: '56px' }),
        makeNode({ id: 't2', tag: 'h2', directText: 'Section Heading' }, { fontSize: '32px', fontWeight: '700', lineHeight: '40px' }),
        makeNode({ id: 't3', tag: 'h3', directText: 'Card Title' }, { fontSize: '20px', fontWeight: '600', lineHeight: '28px' }),
        makeNode(
          {
            id: 't4',
            tag: 'p',
            directText: 'Longer body paragraph text representing the baseline reading cadence across pages.',
          },
          { fontSize: '16px', fontWeight: '400', lineHeight: '24px' },
        ),
        makeNode({ id: 't5', tag: 'span', directText: 'Caption note' }, { fontSize: '12px', fontWeight: '500', lineHeight: '16px' }),
        makeNode({ id: 't6', tag: 'code', directText: 'const x = 42;' }, { fontSize: '14px', fontFamily: 'Menlo, monospace', lineHeight: '20px' }),
      ],
    });

    const scale = extractTypeScale([root]);
    expect(scale.baseSizePx).toBe(16);
    expect(scale.modularRatio).toBeGreaterThanOrEqual(1.125);
    expect(scale.modularRatio).toBeLessThanOrEqual(1.618);
    expect(scale.byRole.display?.fontSizePx).toBe(48);
    expect(scale.byRole.body?.fontSizePx).toBe(16);
    expect(scale.byRole.mono).toBeDefined();
    expect(scale.fontFamilies.mono).toContain('monospace');
  });
});
