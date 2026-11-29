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
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadExamples, splitOf } from '../src/dataset.ts';
import { chatFor, toMini } from '../src/local.ts';

const dataDir = path.resolve(process.env.DATA_DIR || './data');
const examples = await loadExamples(dataDir);
if (!examples.length) {
  console.error(`No examples in ${path.join(dataDir, 'dataset')} yet.`);
  process.exit(1);
}

const files: Record<string, string[]> = { train: [], valid: [], test: [] };
for (const ex of examples) {
  const messages = [...chatFor(ex.input), { role: 'assistant', content: JSON.stringify(toMini(ex.label)) }];
  files[splitOf(ex.id)].push(JSON.stringify({ messages }));
}
// Trainers need a validation file with at least one batch (MLX defaults to 2). With only a
// handful of examples it can come out smaller, so top it up from training examples
// (validation only watches the loss; it doesn't train).
if (files.valid.length < 2) files.valid = [...files.valid, ...files.train.slice(0, 2 - files.valid.length)];
if (!files.test.length) console.warn('No test examples yet: score on more data later with npm run eval -- --split test.');
const out = path.join(dataDir, 'training');
await mkdir(out, { recursive: true });
for (const [name, lines] of Object.entries(files)) await writeFile(path.join(out, `${name}.jsonl`), lines.join('\n') + (lines.length ? '\n' : ''));
console.log(`Wrote ${files.train.length} train, ${files.valid.length} valid, ${files.test.length} test examples to ${out}`);
