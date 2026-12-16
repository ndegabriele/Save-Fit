/**
 * model-test's OpenRouter models: the server's OpenRouter client (src/openrouter.ts), asked for a
 * workout with the same system prompt and schema as Claude. Needs OPENROUTER_API_KEY in server/.env.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { jsonInstructions, parseJson } from '../src/convert.ts';
import { askOpenRouterJson } from '../src/openrouter.ts';
import { PlanSchema, type WorkoutPlan } from '../src/schema.ts';

export { isOpenRouter, resolveOpenRouter } from '../src/openrouter.ts';

export async function askOpenRouter(model: string, effort: 'low' | 'medium' | 'high', system: string, content: Anthropic.Beta.BetaContentBlockParam[]) {
  const r = await askOpenRouterJson(model, effort, system + jsonInstructions(PlanSchema), content, (text) => parseJson(text, PlanSchema));
  return { plan: r.value as WorkoutPlan, input: r.input, output: r.output, cost: r.cost };
}
