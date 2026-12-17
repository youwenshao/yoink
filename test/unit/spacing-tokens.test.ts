import { describe, expect, it } from 'vitest';
import { extractSpacingAndSurfaceVocab } from '../../src/stages/distill/spacing-tokens.js';
import { makeNode } from '../fixtures/mock-ir.js';

describe('spacing-tokens distillation', () => {
  it('detects 8px base quantum, radii, shadows, and WAAPI motion tokens', () => {
    const root = makeNode(
      {
        id: 'body',
        tag: 'body',
        children: [
          makeNode(
            {
              id: 'sec1',
              tag: 'section',
              rect: { x: 0, y: 0, width: 1440, height: 400 },
              children: [
                makeNode(
                  { id: 'c1', tag: 'div', rect: { x: 32, y: 32, width: 320, height: 200 } },
                  {
                    paddingTop: '24px',
                    paddingRight: '24px',
                    paddingBottom: '24px',
                    paddingLeft: '24px',
                    borderTopLeftRadius: '12px',
                    boxShadow: '0px 4px 12px rgba(0,0,0,0.1)',
                    transitionDuration: '200ms',
                    transitionTimingFunction: 'ease-out',
                  },
                ),
              ],
            },
            {
              maxWidth: '1120px',
              paddingTop: '64px',
              paddingBottom: '64px',
              rowGap: '24px',
              columnGap: '24px',
            },
          ),
        ],
      },
      {},
    );

    const res = extractSpacingAndSurfaceVocab([root], [
      {
        id: 'pulse',
        nodeId: 'c1',
        animationName: 'pulseBadge',
        playState: 'running',
        durationMs: 2400,
        delayMs: 0,
        iterations: 'infinite',
        direction: 'normal',
        easing: 'ease-in-out',
        fill: 'none',
        keyframes: [
          { offset: 0, opacity: '1' },
          { offset: 1, opacity: '0.8' },
        ],
      },
    ]);

    expect(res.spacing.baseQuantumPx).toBe(8);
    expect(res.spacing.gridFitScore).toBeGreaterThanOrEqual(0.9);
    expect(res.spacing.containerMaxWidthsPx).toContain(1120);
    expect(res.radii.tokens.some((r) => r.px === 12)).toBe(true);
    expect(res.shadows.tokens.length).toBe(1);
    expect(res.motion.tokens.some((m) => m.kind === 'transition' && m.durationMs === 200)).toBe(true);
    expect(res.motion.tokens.some((m) => m.kind === 'keyframe' && m.name === 'pulseBadge')).toBe(true);
  });
});
