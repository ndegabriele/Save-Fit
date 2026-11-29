/**
 * Turns the saved examples into fine-tuning files for a small model.
 *
 *   npm run export-dataset
 *
 * Writes DATA_DIR/training/{train,valid,test}.jsonl in the chat format MLX-LM, Unsloth and
 * Hugging Face TRL all read: {"messages":[system, user, assistant]}. The assistant turn is the
 * compact JSON the local engine asks for, so a trained model answers exactly like it is used.
 * Each example always lands in the same split (by id), so the test set never leaks into training.
 *
 *   npm run export-dataset -- --frames 8
 *
 * Also writes DATA_DIR/training-vision/ for a vision model (mlx_vlm.train): the same chats plus
 * "images", the paths of up to N saved frames spread over the video. Examples without saved
 * frames are left out of it (npm run reread-dataset adds frames to older ones).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { framesDir, loadExamples, pickFrames, splitOf } from '../src/dataset.ts';
import { chatFor, toMini, visionTrainingChat } from '../src/local.ts';

const { values } = parseArgs({ options: { frames: { type: 'string', default: '0' } } });
const maxFrames = Number(values.frames) || 0;

const dataDir = path.resolve(process.env.DATA_DIR || './data');
const examples = await loadExamples(dataDir);
if (!examples.length) {
  console.error(`No examples in ${path.join(dataDir, 'dataset')} yet.`);
  process.exit(1);
}

const files: Record<string, string[]> = { train: [], valid: [], test: [] };
const vision: Record<string, string[]> = { train: [], valid: [], test: [] };
for (const ex of examples) {
  const answer = { role: 'assistant', content: JSON.stringify(toMini(ex.label)) };
  files[splitOf(ex.id)].push(JSON.stringify({ messages: [...chatFor(ex.input), answer] }));
  const frames = maxFrames ? pickFrames(ex, maxFrames) : [];
  if (frames.length) {
    const images = frames.map((f) => path.join(framesDir(dataDir, ex.id), f.file));
    vision[splitOf(ex.id)].push(JSON.stringify({ images, messages: [...visionTrainingChat(ex.input, frames), answer] }));
  }
}
// Trainers need a validation file with at least one batch (MLX defaults to 2). With only a
// handful of examples it can come out smaller, so top it up from training examples
// (validation only watches the loss; it doesn't train).
const topUp = (f: Record<string, string[]>) => {
  if (f.valid.length < 2) f.valid = [...f.valid, ...f.train.slice(0, 2 - f.valid.length)];
};
topUp(files);
topUp(vision);
if (!files.test.length) console.warn('No test examples yet: score on more data later with npm run eval -- --split test.');
const out = path.join(dataDir, 'training');
await mkdir(out, { recursive: true });
for (const [name, lines] of Object.entries(files)) await writeFile(path.join(out, `${name}.jsonl`), lines.join('\n') + (lines.length ? '\n' : ''));
console.log(`Wrote ${files.train.length} train, ${files.valid.length} valid, ${files.test.length} test examples to ${out}`);

if (maxFrames) {
  const n = vision.train.length + vision.test.length;
  if (!n) console.warn('No examples have saved frames yet. Run npm run reread-dataset first.');
  else {
    const vout = path.join(dataDir, 'training-vision');
    await mkdir(vout, { recursive: true });
    for (const [name, lines] of Object.entries(vision)) await writeFile(path.join(vout, `${name}.jsonl`), lines.join('\n') + (lines.length ? '\n' : ''));
    console.log(
      `Wrote ${vision.train.length} train, ${vision.valid.length} valid, ${vision.test.length} test examples with up to ${maxFrames} frames each to ${vout}`,
    );
  }
}
