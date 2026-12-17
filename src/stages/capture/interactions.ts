import type { CDPSession, Page } from 'playwright-core';
import type { StateDelta } from '../../types/ir.js';

const MONITORED_STATE_PROPS = [
  'backgroundColor',
  'backgroundImage',
  'color',
  'borderColor',
  'borderTopColor',
  'boxShadow',
  'transform',
  'opacity',
  'outlineColor',
  'outlineWidth',
  'textDecorationLine',
] as const;

/**
 * Probes interactive elements (`a`, `button`, `[role="button"]`, `input`, `[data-yoink-interactive]`)
 * via CDP `CSS.forcePseudoState` for `:hover`, `:focus`, and `:active` states and records
 * any non-trivial computed style deltas. Always clears forced pseudo states afterwards.
 */
export async function captureInteractionStates(
  page: Page,
  cdp: CDPSession,
  interactiveNodeIds: string[],
  maxNodes = 40,
): Promise<{ stateDeltas: StateDelta[]; probedCount: number }> {
  const stateDeltas: StateDelta[] = [];
  const targetIds = interactiveNodeIds.slice(0, maxNodes);
  if (targetIds.length === 0) {
    return { stateDeltas, probedCount: 0 };
  }

  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  await cdp.send('DOM.getDocument', { depth: 0 });

  let probedCount = 0;

  const readProps = async (yoinkId: string): Promise<Record<string, string> | null> => {
    return page.evaluate(
      ({ id, props }) => {
        const el = document.querySelector(`[data-yoink-id="${id}"]`);
        if (!el) return null;
        const cs = getComputedStyle(el);
        const out: Record<string, string> = {};
        for (const p of props) {
          out[p] = cs[p as keyof CSSStyleDeclaration] as string;
        }
        return out;
      },
      { id: yoinkId, props: [...MONITORED_STATE_PROPS] },
    );
  };

  for (const yoinkId of targetIds) {
    let cdpNodeId: number | null = null;
    try {
      const evalRes = await cdp.send('Runtime.evaluate', {
        expression: `document.querySelector('[data-yoink-id="${yoinkId}"]')`,
        returnByValue: false,
      });
      const objectId = evalRes.result?.objectId;
      if (!objectId) continue;

      const reqNode = await cdp.send('DOM.requestNode', { objectId });
      cdpNodeId = reqNode.nodeId;
      if (!cdpNodeId || cdpNodeId === 0) continue;

      const baseline = await readProps(yoinkId);
      if (!baseline) continue;
      probedCount++;

      for (const pseudo of ['hover', 'focus', 'active'] as const) {
        try {
          await cdp.send('CSS.forcePseudoState', {
            nodeId: cdpNodeId,
            forcedPseudoClasses: [pseudo],
          });
          const after = await readProps(yoinkId);
          if (after) {
            const changes: Record<string, { before: string; after: string }> = {};
            for (const prop of MONITORED_STATE_PROPS) {
              if (baseline[prop] !== after[prop]) {
                changes[prop] = { before: baseline[prop], after: after[prop] };
              }
            }
            if (Object.keys(changes).length > 0) {
              stateDeltas.push({
                nodeId: yoinkId,
                pseudoState: pseudo,
                changes,
              });
            }
          }
        } finally {
          await cdp.send('CSS.forcePseudoState', {
            nodeId: cdpNodeId,
            forcedPseudoClasses: [],
          }).catch(() => {});
        }
      }
    } catch {
      if (cdpNodeId) {
        await cdp.send('CSS.forcePseudoState', {
          nodeId: cdpNodeId,
          forcedPseudoClasses: [],
        }).catch(() => {});
      }
    }
  }

  // Safely probe closed modal/disclosure triggers if explicitly marked with aria-haspopup or aria-expanded=false
  // without navigating away
  try {
    const expandableIds = await page.evaluate(() => {
      const els = Array.from(
        document.querySelectorAll('[aria-expanded="false"][data-yoink-id], [aria-haspopup="dialog"][data-yoink-id]'),
      );
      return els.slice(0, 3).map((el) => el.getAttribute('data-yoink-id')).filter(Boolean) as string[];
    });

    for (const id of expandableIds) {
      const beforeCount = await page.evaluate(() => document.querySelectorAll('*').length);
      await page.evaluate((targetId) => {
        const el = document.querySelector(`[data-yoink-id="${targetId}"]`) as HTMLElement | null;
        if (el && el.tagName.toLowerCase() === 'button') {
          el.click();
        }
      }, id);
      const afterExpanded = await page.evaluate((targetId) => {
        const el = document.querySelector(`[data-yoink-id="${targetId}"]`);
        return {
          expanded: el?.getAttribute('aria-expanded'),
          count: document.querySelectorAll('*').length,
        };
      }, id);
      if (afterExpanded.expanded === 'true' || afterExpanded.count > beforeCount) {
        stateDeltas.push({
          nodeId: id,
          pseudoState: 'expanded',
          changes: {
            domNodes: { before: String(beforeCount), after: String(afterExpanded.count) },
          },
        });
        await page.keyboard.press('Escape').catch(() => {});
      }
    }
  } catch {
    // non-fatal
  }

  return { stateDeltas, probedCount };
}
