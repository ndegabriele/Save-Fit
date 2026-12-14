/**
 * Google Gemini for model-test only: the same video call (system prompt, post text, stills) sent to
 * Gemini's REST API, so its workouts and cost can be compared with Claude's. Not used by the server.
 * Needs GEMINI_API_KEY in server/.env.
 *
 * Prices aren't in Google's API: these are per million tokens (input, output) from public comparison
 * pages in Dec 2026 (Flash said to double on Jan 1 2027). Override with
 * GEMINI_PRICES='{"gemini-3.8-flash":[1.5,7.5]}' when Google's own price page says otherwise.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { jsonInstructions, parseJson } from '../src/convert.ts';
import { PlanSchema, type WorkoutPlan } from '../src/schema.ts';

const API = 'https://generativelanguage.googleapis.com/v1beta';
const PRICES: Record<string, [number, number]> = {
  'gemini-3.8-flash': [0.75, 3.75],
  'flash-lite': [0.25, 1.5],
  ...(JSON.parse(process.env.GEMINI_PRICES || '{}') as Record<string, [number, number]>),
};

function key(): string {
  const k = process.env.GEMINI_API_KEY;
  if (!k) throw new Error('No GEMINI_API_KEY in server/.env');
  return k;
}

/** Google often answers 503 (busy) or 429 (per-minute limit): wait and try again, up to 6 times. */
async function call(pathAndQuery: string, body?: unknown): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}/${pathAndQuery}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-goog-api-key': key(), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (res.ok) return JSON.parse(text);
    if ((res.status === 503 || res.status === 429 || res.status === 500) && attempt < 6) {
      const wait = Math.min(60, 5 * 2 ** attempt);
      console.log(`  (Gemini ${res.status}, retrying in ${wait} s)`);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    throw new Error(`Gemini ${res.status}: ${text.slice(0, 300)}`);
  }
}

/**
 * The model id for a short name: "gemini" is Flash (gemini-3.8-flash), "gemini-lite" the newest
 * Flash-Lite this key can use (asked from Google's model list). A full id is used as given.
 */
export async function resolveGemini(name: string): Promise<string> {
  if (name === 'gemini') return 'gemini-3.8-flash';
  if (name !== 'gemini-lite') return name;
  const list = (await call('models?pageSize=200')) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
  const ids = (list.models ?? [])
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((id) => /flash-lite/.test(id) && !/preview|image|tts|live|audio|exp/.test(id))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  if (!ids.length) throw new Error('No Gemini Flash-Lite model found for this key');
  return ids[0]!;
}

const priceOf = (model: string): [number, number] | null => PRICES[model] ?? (/flash-lite/.test(model) ? PRICES['flash-lite']! : null);

/** Claude content blocks (text, base64 images) as Gemini parts. */
type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
function partsOf(content: Anthropic.Beta.BetaContentBlockParam[]): Part[] {
  return content.flatMap((b): Part[] => {
    if (b.type === 'text') return [{ text: b.text }];
    if (b.type === 'image' && b.source.type === 'base64') return [{ inlineData: { mimeType: b.source.media_type, data: b.source.data } }];
    return [];
  });
}

/** One workout from Gemini, checked against the same schema as Claude's, with one fix if it doesn't match. */
export async function askGemini(model: string, effort: 'low' | 'medium' | 'high', system: string, content: Anthropic.Beta.BetaContentBlockParam[]) {
  const contents: { role: string; parts: unknown[] }[] = [{ role: 'user', parts: partsOf(content) }];
  let input = 0;
  let output = 0;
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await call(`models/${model}:generateContent`, {
      systemInstruction: { parts: [{ text: system + jsonInstructions(PlanSchema) }] },
      contents,
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 16000, thinkingConfig: { thinkingLevel: effort.toUpperCase() } },
    });
    const u = r.usageMetadata ?? {};
    input += u.promptTokenCount ?? 0;
    output += (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
    const parts = (r.candidates?.[0]?.content?.parts ?? []) as { text?: string; thought?: boolean }[];
    const text = parts.filter((p) => !p.thought && p.text).map((p) => p.text).join('');
    const parsed = parseJson(text, PlanSchema);
    const price = priceOf(model);
    const cost = price ? (input * price[0] + output * price[1]) / 1e6 : 0;
    if (parsed.ok) return { plan: parsed.value as WorkoutPlan, input, output, cost, priced: Boolean(price) };
    lastError = parsed.error;
    contents.push({ role: 'model', parts: [{ text: text || '(empty)' }] });
    contents.push({ role: 'user', parts: [{ text: `That JSON doesn't match the schema: ${parsed.error}\nReply with the complete corrected JSON only.` }] });
  }
  throw new Error(`Gemini's answer didn't match the schema: ${lastError.slice(0, 200)}`);
}
