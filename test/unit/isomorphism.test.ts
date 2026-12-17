import { describe, expect, it } from 'vitest';
import { detectComponents } from '../../src/stages/distill/isomorphism.js';
import { makeNode } from '../fixtures/mock-ir.js';

describe('DOM subtree isomorphism detection', () => {
  it('clusters repeated cards with optional slots and extracts typed props', () => {
    const makeCard = (idx: number, withBadge: boolean) => {
      const children = [
        makeNode({ id: `icon-${idx}`, tag: 'svg', svgMarkup: '<svg viewBox="0 0 24 24"></svg>', rect: { x: 0, y: 0, width: 24, height: 24 } }),
        ...(withBadge
          ? [makeNode({ id: `badge-${idx}`, tag: 'span', semanticHints: ['badge'], directText: 'New', rect: { x: 0, y: 30, width: 48, height: 20 } })]
          : []),
        makeNode({ id: `title-${idx}`, tag: 'h3', directText: `Feature Card Title ${idx}`, rect: { x: 0, y: 60, width: 240, height: 28 } }),
        makeNode({ id: `desc-${idx}`, tag: 'p', directText: `Detailed architectural summary text for card number ${idx}.`, rect: { x: 0, y: 96, width: 240, height: 48 } }),
      ];

      return makeNode(
        {
          id: `card-${idx}`,
          tag: 'article',
          semanticHints: ['feature', 'card'],
          rect: { x: idx * 320, y: 200, width: 300, height: 220 },
          children,
        },
        { display: 'flex', flexDirection: 'column', paddingTop: '24px', borderTopLeftRadius: '12px' },
      );
    };

    const root = makeNode(
      {
        id: 'body',
        tag: 'body',
        rect: { x: 0, y: 0, width: 1440, height: 900 },
        children: [
          makeNode(
            {
              id: 'grid',
              tag: 'div',
              rect: { x: 0, y: 180, width: 1120, height: 300 },
              children: [makeCard(1, true), makeCard(2, false), makeCard(3, false)],
            },
            { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr' },
          ),
        ],
      },
      {},
    );

    const inv = detectComponents(root, [
      {
        nodeId: 'card-1',
        pseudoState: 'hover',
        changes: { boxShadow: { before: 'none', after: '0 8px 20px rgba(0,0,0,0.12)' } },
      },
    ]);

    const featureComp = inv.components.find((c) => c.isRepeated);
    expect(featureComp).toBeDefined();
    expect(featureComp!.instanceCount).toBe(3);
    expect(featureComp!.name).toContain('FeatureCard');
    expect(featureComp!.slots.some((s) => s.kind === 'icon')).toBe(true);
    expect(featureComp!.slots.some((s) => s.kind === 'badge' && !s.required)).toBe(true);
    expect(featureComp!.slots.some((s) => s.name === 'title' && s.required)).toBe(true);
    expect(featureComp!.interactionStates.length).toBe(1);
  });
});
