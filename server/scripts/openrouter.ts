/**
 * Other companies' cheap vision models through OpenRouter, for model-test only: the same video call
 * (system prompt, post text, stills) so their workouts and cost can be compared with Claude's.
 * Not used by the server. Needs OPENROUTER_API_KEY in server/.env (and some credit on the account).
 *
 * Short names pick the newest matching model that takes images, from OpenRouter's model list:
 *   luna          OpenAI GPT-6 Luna
 *   deepseek      DeepSeek V4.x Flash (the newest one that takes images)
 *   grok          xAI Grok (newest that takes images)
 *   terra / sol   OpenAI's middle / top GPT (newest)
 *   qwen-vl       Alibaba Qwen VL Plus
 *   qwen-vl-flash Alibaba Qwen VL Flash
 *   mistral       Mistral Small
 *   nova          Amazon Nova Lite
 * A full OpenRouter id (e.g. "or/openai/gpt-6-luna") is used as given. The cost is what OpenRouter
 * reports it charged, so no price table is needed.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { jsonInstructions, parseJson } from '../src/convert.ts';
import { PlanSchema, type WorkoutPlan } from '../src/schema.ts';

const API = 'https://openrouter.ai/api/v1';

const PATTERNS: Record<string, RegExp> = {
  luna: /^openai\/gpt-[\d.]+-luna$|^openai\/gpt-luna/,
  deepseek: /^deepseek\/deepseek-v[\d.]+-flash/,
  grok: /^x-ai\/grok-[\d.]+(-fast)?$/,
  terra: /^openai\/gpt-[\d.]+-terra$/,
  sol: /^openai\/gpt-[\d.]+-sol$/,
  'qwen-vl': /^qwen\/qwen[\d.]*-vl-plus/,
  'qwen-vl-flash': /^qwen\/qwen[\d.]*-vl-flash/,
  mistral: /^mistralai\/mistral-small/,
  nova: /^amazon\/nova-[\d.]*-?lite/,
};
export const isOpenRouter = (name: string) => name in PATTERNS || name.startsWith('or/');

function key(): string {
  const k = process.env.OPENROUTER_API_KEY;
  if (!k) throw new Error('No OPENROUTER_API_KEY in server/.env');
  return k;
}

/** OpenRouter sometimes answers 429/502/503 when a provider is busy: wait and try again, up to 6 times. */
async function call(pathName: string, body?: unknown): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}/${pathName}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${key()}`, 'Content-Type': 'application/json', 'X-Title': 'model-test' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (res.ok) {
      const json = JSON.parse(text);
      if (json.error) throw new Error(`OpenRouter: ${JSON.stringify(json.error).slice(0, 300)}`);
      return json;
    }
    if ([429, 500, 502, 503, 529].includes(res.status) && attempt < 6) {
      const wait = Math.min(60, 5 * 2 ** attempt);
      console.log(`  (OpenRouter ${res.status}, retrying in ${wait} s)`);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    throw new Error(`OpenRouter ${res.status}: ${text.slice(0, 300)}`);
  }
}

let list: { id: string; created?: number; architecture?: { input_modalities?: string[] } }[] | null = null;

/** The OpenRouter model id for a short name (newest image-reading match), or a full "or/<id>" as given. */
export async function resolveOpenRouter(name: string): Promise<string> {
  if (name.startsWith('or/')) return name.slice(3);
  list ??= (await call('models')).data;
  const ids = list!
    .filter((m) => m.architecture?.input_modalities?.includes('image') && !m.id.includes(':'))
    .filter((m) => PATTERNS[name]!.test(m.id))
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
  if (!ids.length) {
    const near = list!.map((m) => m.id).filter((id) => id.includes(name.split('-')[0]!)).slice(0, 8);
    throw new Error(`No OpenRouter model that reads images matches "${name}". Close ids (use as or/<id>): ${near.join(', ') || 'none'}`);
  }
  return ids[0]!.id;
}

/** Claude content blocks (text, base64 images) as OpenAI-style message parts. */
type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
function partsOf(content: Anthropic.Beta.BetaContentBlockParam[]): Part[] {
  return content.flatMap((b): Part[] => {
    if (b.type === 'text') return [{ type: 'text', text: b.text }];
    if (b.type === 'image' && b.source.type === 'base64') return [{ type: 'image_url', image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } }];
    return [];
  });
}

/** One workout, checked against the same schema as Claude's, with one fix if it doesn't match. */
export async function askOpenRouter(model: string, effort: 'low' | 'medium' | 'high', system: string, content: Anthropic.Beta.BetaContentBlockParam[]) {
  const messages: { role: string; content: unknown }[] = [
    { role: 'system', content: system + jsonInstructions(PlanSchema) },
    { role: 'user', content: partsOf(content) },
  ];
  let input = 0;
  let output = 0;
  let cost = 0;
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await call('chat/completions', {
      model,
      messages,
      max_tokens: 16000,
      response_format: { type: 'json_object' },
      reasoning: { effort },
      usage: { include: true },
    });
    const u = r.usage ?? {};
    input += u.prompt_tokens ?? 0;
    output += u.completion_tokens ?? 0;
    cost += Number(u.cost ?? 0);
    const text = String(r.choices?.[0]?.message?.content ?? '').replace(/^```(?:json)?\s*|\s*```$/g, '');
    const parsed = parseJson(text, PlanSchema);
    if (parsed.ok) return { plan: parsed.value as WorkoutPlan, input, output, cost };
    lastError = parsed.error;
    messages.push({ role: 'assistant', content: text || '(empty)' });
    messages.push({ role: 'user', content: `That JSON doesn't match the schema: ${parsed.error}\nReply with the complete corrected JSON only.` });
  }
  throw new Error(`The answer didn't match the schema: ${lastError.slice(0, 200)}`);
}
