import { describe, expect, it } from 'vitest';
import { DeterministicLifterProvider } from '../../src/stages/lift/llm-provider.js';
import type { DistilledSite } from '../../src/types/distill.js';

describe('pluggable LifterLLMProvider', () => {
  it('supports DeterministicLifterProvider without external API keys', async () => {
    const provider = new DeterministicLifterProvider();
    expect(provider.name).toBe('deterministic');

    const mockDistilled = {
      inventory: {
        components: [
          { id: 'comp-featurecard', name: 'FeatureCard' },
          { id: 'comp-navbar', name: 'Navbar' },
        ],
      },
      blueprint: {
        bands: [
          { id: 'band-1', role: 'header' },
          { id: 'band-2', role: 'hero' },
        ],
      },
    } as unknown as DistilledSite;

    const suggestion = await provider.suggestSemantics({
      distilled: mockDistilled,
      screenshotRegions: [],
    });

    expect(suggestion.componentNames['comp-featurecard']).toBe('FeatureCard');
    expect(suggestion.bandRoles['band-2']).toBe('hero');
  });
});
