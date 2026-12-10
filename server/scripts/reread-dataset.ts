/**
 * Adds on-screen text (OCR) and saved frames to examples recorded before those existed, by
 * downloading each post again. Claude's answers are kept; only the small model's inputs gain them.
 *
 *   npm run reread-dataset              # every example without on-screen text
 *   npm run reread-dataset -- --limit 5
 *
 * Needs tesseract (brew install tesseract). Posts that were deleted or made private are skipped.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ON_SCREEN_HEADING } from '../src/convert.ts';
import { datasetDir, loadExamples, saveFrames } from '../src/dataset.ts';
import { fetchMedia } from '../src/media.ts';

const { values } = parseArgs({
  options: {
    limit: { type: 'string' },
    data: { type: 'string', default: process.env.DATA_DIR || './data' },
  },
});

const dataDir = path.resolve(values.data!);
const todo = (await loadExamples(dataDir))
  .filter((ex) => ex.sourceUrl && (!ex.input.includes(ON_SCREEN_HEADING) || !ex.frameFiles?.length))
  .slice(0, values.limit ? Number(values.limit) : undefined);
if (!todo.length) {
  console.log('Every example already has on-screen text and frames (or has no link to download again).');
  process.exit(0);
}

console.log(`Reading on-screen text for ${todo.length} example${todo.length === 1 ? '' : 's'}...`);
let updated = 0;
for (const [i, ex] of todo.entries()) {
  const dir = await mkdtemp(path.join(tmpdir(), 'wodstash-ocr-'));
  try {
    const media = await fetchMedia(ex.sourceUrl!, dir, () => {});
    const hasText = ex.input.includes(ON_SCREEN_HEADING);
    const input = !hasText && media.onScreenText ? `${ex.input}\n\n${ON_SCREEN_HEADING}\n${media.onScreenText}` : ex.input;
    const frameFiles = ex.frameFiles?.length ? ex.frameFiles : await saveFrames(dataDir, ex.id, dir, media.frames);
    await writeFile(path.join(datasetDir(dataDir), `${ex.id}.json`), JSON.stringify({ ...ex, input, ...(frameFiles.length ? { frameFiles } : {}) }, null, 2));
    updated++;
    const lines = media.onScreenText ? media.onScreenText.split('\n').length : 0;
    console.log(`  ${i + 1}/${todo.length} ${lines} text lines, ${frameFiles.length} frames  ${ex.sourceUrl}`);
  } catch (e) {
    console.log(`  ${i + 1}/${todo.length} skipped: ${(e as Error).message.slice(0, 120)}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
console.log(`Updated ${updated} of ${todo.length}. Run npm run export-dataset next.`);
