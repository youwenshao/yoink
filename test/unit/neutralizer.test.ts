import { describe, expect, it } from 'vitest';
import { auditNeutralization, generateNeutralPlaceholder } from '../../src/stages/lift/neutralizer.js';
import type { GeneratedFile } from '../../src/types/lift.js';

describe('content neutralizer & audit gate', () => {
  it('generates length-matched architectural placeholder text', () => {
    const out = generateNeutralPlaceholder('description', 8, 56, 3);
    expect(out.split(/\s+/).length).toBeGreaterThanOrEqual(5);
    expect(out.length).toBeGreaterThan(20);
  });

  it('passes clean skeleton files and flags verbatim 3-grams, external URLs, and binary data URIs', () => {
    const sourceCopy = ['Observability infrastructure engineered for high frequency workloads'];

    const cleanFiles: GeneratedFile[] = [
      {
        path: 'PageSkeleton.tsx',
        kind: 'tsx',
        content: `export const PageSkeleton = () => <main><h1>Modular System Architecture</h1></main>;`,
      },
    ];
    const cleanAudit = auditNeutralization(cleanFiles, sourceCopy, 'https://aether.example');
    expect(cleanAudit.passed).toBe(true);
    expect(cleanAudit.verbatimThreeGramMatches).toHaveLength(0);
    expect(cleanAudit.externalUrlLeaks).toHaveLength(0);
    expect(cleanAudit.binaryAssetLeaks).toHaveLength(0);

    const leakyFiles: GeneratedFile[] = [
      {
        path: 'Leaky.tsx',
        kind: 'tsx',
        content: `
          export const Leaky = () => (
            <div>
              <p>Observability infrastructure engineered for you</p>
              <img src="https://aether.example/logo.png" />
              <img src="data:image/png;base64,iVBORw0KGgo=" />
            </div>
          );
        `,
      },
    ];
    const leakyAudit = auditNeutralization(leakyFiles, sourceCopy, 'https://aether.example');
    expect(leakyAudit.passed).toBe(false);
    expect(leakyAudit.verbatimThreeGramMatches.length).toBeGreaterThan(0);
    expect(leakyAudit.externalUrlLeaks.length).toBeGreaterThan(0);
    expect(leakyAudit.binaryAssetLeaks.length).toBeGreaterThan(0);
  });
});
