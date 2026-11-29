/**
 * Turns the saved examples into fine-tuning files for a small model.
 *
 *   npm run export-dataset
 *
 * Writes DATA_DIR/training/{train,valid,test}.jsonl in the chat format MLX-LM, Unsloth and
 * Hugging Face TRL all read: {"messages":[system, user, assistant]}. The assistant turn is the
 * compact JSON the local engine asks for, so a trained model answers exactly like it is used.
 * Each example always lands in the same split (by id), so the test set never leaks into training.
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadExamples } from '../src/dataset.ts';
import { chatFor, toMini } from '../src/local.ts';

const dataDir = path.resolve(process.env.DATA_DIR || './data');
const examples = await loadExamples(dataDir);
if (!examples.length) {
  console.error(`No examples in ${path.join(dataDir, 'dataset')} yet.`);
  process.exit(1);
}

const split = (id: string) => {
  const n = createHash('sha256').update(id).digest()[0] / 256;
  return n < 0.8 ? 'train' : n < 0.9 ? 'valid' : 'test';
};
const files: Record<string, string[]> = { train: [], valid: [], test: [] };
for (const ex of examples) {
  const messages = [...chatFor(ex.input), { role: 'assistant', content: JSON.stringify(toMini(ex.label)) }];
  files[split(ex.id)].push(JSON.stringify({ messages }));
}
const out = path.join(dataDir, 'training');
await mkdir(out, { recursive: true });
for (const [name, lines] of Object.entries(files)) await writeFile(path.join(out, `${name}.jsonl`), lines.join('\n') + (lines.length ? '\n' : ''));
console.log(`Wrote ${files.train.length} train, ${files.valid.length} valid, ${files.test.length} test examples to ${out}`);
