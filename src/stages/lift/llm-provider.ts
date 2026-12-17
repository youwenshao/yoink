import type {
  LifterLLMProvider,
  LifterMultimodalInput,
  SemanticNamingSuggestion,
} from '../../types/lift.js';

/**
 * Default deterministic zero-key provider. Infers clean PascalCase component names
 * and semantic band roles directly from structural & token heuristics.
 */
export class DeterministicLifterProvider implements LifterLLMProvider {
  readonly name = 'deterministic';

  async suggestSemantics(input: LifterMultimodalInput): Promise<SemanticNamingSuggestion> {
    const componentNames: Record<string, string> = {};
    const bandRoles: Record<string, string> = {};

    for (const comp of input.distilled.inventory.components) {
      componentNames[comp.id] = comp.name;
    }
    for (const band of input.distilled.blueprint.bands) {
      bandRoles[band.id] = band.role;
    }

    return {
      componentNames,
      bandRoles,
      rationale: 'Deterministic structural & semantic-hint naming without external API calls.',
    };
  }
}

/**
 * Optional Gemini multimodal lifter provider (activated when GEMINI_API_KEY / GOOGLE_API_KEY is set).
 * Sends band screenshot regions + distilled DOM summary jointly for multimodal semantic naming.
 */
export class GeminiLifterProvider implements LifterLLMProvider {
  readonly name = 'gemini';
  private apiKey: string;
  private model: string;

  constructor(apiKey: string, model = 'gemini-2.5-flash') {
    this.apiKey = apiKey;
    this.model = model;
  }

  async suggestSemantics(input: LifterMultimodalInput): Promise<SemanticNamingSuggestion> {
    const fallback = new DeterministicLifterProvider();
    try {
      const parts: Array<Record<string, unknown>> = [
        {
          text: [
            'You are a design-system decompiler. Given distilled UI components and band screenshots,',
            'return ONLY JSON with keys "componentNames" (map componentId -> PascalCase name) and',
            '"bandRoles" (map bandId -> semantic role). Never include brand names or verbatim copy.',
            `Components: ${JSON.stringify(
              input.distilled.inventory.components.map((c) => ({
                id: c.id,
                currentName: c.name,
                category: c.semanticCategory,
                slots: c.slots.map((s) => s.kind),
              })),
            )}`,
            `Bands: ${JSON.stringify(input.screenshotRegions.map((r) => ({ bandId: r.bandId, role: r.role, dom: r.domSummary })))}`,
          ].join('\n'),
        },
      ];

      for (const region of input.screenshotRegions.slice(0, 4)) {
        if (region.pngBase64) {
          parts.push({
            inlineData: {
              mimeType: 'image/png',
              data: region.pngBase64,
            },
          });
        }
      }

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      });

      if (!res.ok) return fallback.suggestSemantics(input);
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const raw = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!raw) return fallback.suggestSemantics(input);
      const parsed = JSON.parse(raw) as SemanticNamingSuggestion;
      return {
        componentNames: parsed.componentNames || {},
        bandRoles: parsed.bandRoles || {},
        rationale: 'Multimodal Gemini semantic lifting',
      };
    } catch {
      return fallback.suggestSemantics(input);
    }
  }
}

/**
 * Optional OpenAI multimodal lifter provider (activated when OPENAI_API_KEY is set).
 */
export class OpenAILifterProvider implements LifterLLMProvider {
  readonly name = 'openai';
  private apiKey: string;
  private model: string;

  constructor(apiKey: string, model = 'gpt-4o-mini') {
    this.apiKey = apiKey;
    this.model = model;
  }

  async suggestSemantics(input: LifterMultimodalInput): Promise<SemanticNamingSuggestion> {
    const fallback = new DeterministicLifterProvider();
    try {
      const content: Array<Record<string, unknown>> = [
        {
          type: 'text',
          text: [
            'You are a design-system decompiler. Return ONLY JSON with "componentNames" and "bandRoles".',
            `Components: ${JSON.stringify(
              input.distilled.inventory.components.map((c) => ({
                id: c.id,
                currentName: c.name,
                category: c.semanticCategory,
              })),
            )}`,
          ].join('\n'),
        },
      ];
      for (const region of input.screenshotRegions.slice(0, 3)) {
        if (region.pngBase64) {
          content.push({
            type: 'image_url',
            image_url: { url: `data:image/png;base64,${region.pngBase64}` },
          });
        }
      }

      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content }],
        }),
      });
      if (!res.ok) return fallback.suggestSemantics(input);
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const raw = data.choices?.[0]?.message?.content;
      if (!raw) return fallback.suggestSemantics(input);
      const parsed = JSON.parse(raw) as SemanticNamingSuggestion;
      return {
        componentNames: parsed.componentNames || {},
        bandRoles: parsed.bandRoles || {},
        rationale: 'Multimodal OpenAI semantic lifting',
      };
    } catch {
      return fallback.suggestSemantics(input);
    }
  }
}

export function resolveDefaultLifterProvider(): LifterLLMProvider {
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (geminiKey) return new GeminiLifterProvider(geminiKey);
  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) return new OpenAILifterProvider(openaiKey);
  return new DeterministicLifterProvider();
}
