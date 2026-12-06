# Small local model

This is the test bench for the AI that will later run inside the app. Instead of Claude, a tiny
open model running in [llama.cpp](https://github.com/ggml-org/llama.cpp) on your Mac turns the
post into a workout. It is the same engine (llama.cpp) the app will use on the phone through
llama.rn, so a model that scores well here will score the same on the phone. Only the speed
differs.

Plan: test the **smallest** models first and only move up if they miss.

| Model | Parameters | File (approx.) | llama-server flag |
| --- | --- | --- | --- |
| Gemma 3 270M | 0.27B | ~0.3 GB at Q8 | `-hf ggml-org/gemma-3-270m-it-GGUF` |
| SmolLM2 360M | 0.36B | ~0.4 GB at Q8 | `-hf HuggingFaceTB/SmolLM2-360M-Instruct-GGUF` |
| Qwen3 0.6B | 0.6B | ~0.6 GB at Q8 | `-hf Qwen/Qwen3-0.6B-GGUF:Q8_0` |
| Qwen3 1.7B (only if needed) | 1.7B | ~1.8 GB at Q8 | `-hf Qwen/Qwen3-1.7B-GGUF:Q8_0` |

The repository names could not be checked from the cloud session that wrote this. If one is
wrong, search Hugging Face for the model name plus "GGUF". Q8 is used for testing; the phone
will use a 4-bit file about half the size.

## How the local engine works

- The server still downloads the post, finds the caption, subtitles and scene cuts.
- It also reads the **text printed on the video** at each frame (exercise names, reps, timers)
  with [Tesseract](https://github.com/tesseract-ocr/tesseract), an open-source text reader we
  can ship inside the app, so nothing depends on Apple or Google. Install it once with
  `brew install tesseract`. Without it imports still work, just without this text.
- For a video the user **filmed or picked themselves** (Save a workout → Record / Upload), it
  also turns **what they say** into text with times, using [whisper.cpp](https://github.com/ggml-org/whisper.cpp)
  and an open Whisper model (tiny English to start, about 75 MB), again something we can ship
  inside the app later instead of Apple or Google speech. Set it up once:
  `brew install whisper-cpp`, then in `server/`:
  `mkdir -p models && curl -L -o models/ggml-tiny.en.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin`.
  `WHISPER_MODEL` and `WHISPER_PATH` point elsewhere; `TRANSCRIBE=off` turns it off. Without it
  those imports still work from the frames and the notes. Code: `server/src/transcribe.ts`.
- The small model gets that **text only** (no frames) and fills a compact workout:
  blocks, rounds, rest, and per exercise its name, time or reps, sets, rest and each-side.
  llama.cpp forces the answer to match a JSON schema, so it can't write broken JSON.
- Everything else gets defaults. How-to steps come from the exercise library that Claude imports
  already filled; new exercises play without a how-to. Clips are left out for now.
- Code: `server/src/local.ts`.

## 1. Collect examples (Claude engine)

Every Claude import **the user agreed to share** saves one example in `server/data/dataset/`: the
post as text, its stills, and Claude's answer. These are the test set (and later the training set).
Set `DATASET=off` in `server/.env` to stop recording.

Sharing is the app's **Settings → Privacy → Help improve imports** switch (off until the user turns
it on). It is anonymous: an example holds the post's link without its share tracking (`?igsh=`,
`?_t=`), the public caption, on-screen text and stills, and the workout. No account, device, IP
address, the user's notes, or the exact time (the day only). The user's own videos are never kept.
`bulk-import` always shares (they're your own imports).

When a user with the switch on fixes an imported workout (review or edit screen), the app sends the
fixed moves and numbers to `POST /v1/dataset/corrections`, without the account header and without
the title. They land in `dataset/corrections/`, and `eval` and `export-dataset` use the newest fix of
a post in place of Claude's answer (examples marked `corrected`).

To collect many at once, put the links in a text file (one per line) and run:

```bash
echo "ANTHROPIC_API_KEY=sk-ant-..." >> .env   # once; .env is never committed
npm run bulk-import -- links.txt
```

It imports 3 at a time with Claude (set `CONCURRENCY=3` in `.env` so the server runs 3 too) (about 3 cents each), saves each as an example,
skips links already in the dataset and stops if the key or credit fails. Run it again with
the same file after adding links. The workouts don't go into the app's library.

Gathering links fast: open a coach's reels page in Chrome on the Mac (instagram.com/<name>/reels/),
scroll down to load as many as you want, open the console (Cmd + Option + J) and run:

```js
copy([...new Set([...document.querySelectorAll('a[href*="/reel/"]')].map((a) => a.href))].join('\n'))
```

That copies every reel link on the page. Paste them into links.txt. Pick coaches whose reels are
real workouts, and mix styles (HIIT, strength, EMOM, yoga, on-screen-only reps).

Examples saved before the text reader existed can get it afterwards. This downloads each post
again (posts that were deleted are skipped):

```bash
brew install tesseract
npm run reread-dataset
```

## 2. Run a small model

```bash
brew install llama.cpp
llama-server -hf ggml-org/gemma-3-270m-it-GGUF --port 8080 -c 8192
```

The first run downloads the model. Leave it running.

## 3. Score it against Claude

```bash
cd server
npm run eval -- --label gemma3-270m
```

You get one line per example and a summary in this shape (numbers here are placeholders):

```
gemma3-270m: overall NN% | names NN% | mode NN% | amount NN% | sets NN% | rest NN% | perSide NN% | rounds NN%
median N.Ns per import, 0 failed of 30
```

- **names**: did it find the same exercises (plural, case and word order don't matter).
- **mode / amount / sets / rest / perSide**: on the exercises it found, is each field right.
  Amount means the same reps, or seconds within 10%.
- **rounds**: same blocks with the same rounds.

Every run is added to `server/data/eval/summary.csv`, so models can be compared side by side.
Stop llama-server, start the next model, run `npm run eval` again with a new label.

## 3b. Test a small vision model

A vision model looks at the frames as well as the text. Every import now keeps its frames next
to its example (`data/dataset/frames/`); `npm run reread-dataset` adds them to older examples.
Start the smallest one, then score it with frames:

```bash
llama-server -hf ggml-org/SmolVLM-256M-Instruct-GGUF --port 8080 -c 8192
npm run eval -- --label smolvlm-256m --frames 8      # in server/, another tab
```

`--frames 8` sends 8 frames spread over the video with each post. Compare it with a text-only
model on the same examples (`npm run eval -- --label gemma3-270m`). The next size up is
`ggml-org/SmolVLM-500M-Instruct-GGUF`. Like the text models, these are open models we would
bundle in the app.

### Train the vision model (on the Mac, with MLX-VLM)

The untrained model is the baseline. Training teaches it our JSON, like Gemma, but with the
frames in front of it. `--frames 8` makes export also write `data/training-vision/`: the same
chats plus the paths of 8 frames per example, the way `mlx_vlm.train` reads them. The prompt
is the same one the eval sends (frames first, then their times and the post), so training and
use match.

```bash
npm run export-dataset -- --frames 8
source .venv/bin/activate
pip install mlx-vlm
mlx_vlm.train --model HuggingFaceTB/SmolVLM-256M-Instruct --data data/training-vision \
  --iters 200 --batch-size 1 --max-seq-length 6144 --grad-checkpoint --train-on-completions --learning-rate 1e-4 --output-path data/adapters/smolvlm-256m
```

8 frames make an example about 4,000 tokens, past mlx_vlm's default limit of 2,048, hence
`--max-seq-length 6144`; `--grad-checkpoint` keeps memory down on a MacBook Air. With only
~20 examples the loss starts rising after about 200 steps, so train 200, not 300.
`--train-on-completions` matters: without it the loss also covers the long, identical system
prompt, so the model learns to recite that (val accuracy looks great) and barely learns the
answer. `--learning-rate 1e-4` because the default 1e-5 is too slow for 200 steps.
Note `--output-path` (where the trained weights go). In mlx_vlm, `--adapter-path` means
"resume from", not "save to".

Score it with frames. Stop llama-server first, then:

```bash
mlx_vlm.server --model HuggingFaceTB/SmolVLM-256M-Instruct --adapter-path data/adapters/smolvlm-256m --port 8080
LOCAL_LLM_MODEL=HuggingFaceTB/SmolVLM-256M-Instruct npm run eval -- --label smolvlm-256m-trained --frames 8 --split test
```

If 256M can't read the frames well enough, the next sizes up are
`HuggingFaceTB/SmolVLM-500M-Instruct` and then `HuggingFaceTB/SmolVLM2-2.2B-Instruct`, trained
and scored the same way.

## 4. Try it in the app

```bash
IMPORT_ENGINE=local npm run dev     # in server/, with llama-server still running
```

Imports from the app now use the small model, free, and no Claude key is needed. The log shows
one `[local]` line per import with its time and tokens. Remove `IMPORT_ENGINE=local` to go back
to Claude (which also keeps collecting examples).

## 5. Fine-tune a small model (on the Mac, with MLX)

```bash
cd server
npm run export-dataset     # writes data/training/{train,valid,test}.jsonl
python3 -m venv .venv      # once: Homebrew's Python blocks a global pip install
source .venv/bin/activate  # in every new Terminal window before mlx_lm commands
pip install mlx-lm
mlx_lm.lora --model google/gemma-3-270m-it --train --data data/training \
  --iters 300 --batch-size 2 --adapter-path data/adapters/gemma3-270m
```

- The files are in the chat format MLX-LM, Unsloth and Hugging Face TRL all read. Each workout
  always lands in the same split, so the test workouts are never trained on.
- Google's Gemma models need a free Hugging Face account: accept the licence on the model's page,
  then run `hf auth login` (or `huggingface-cli login`) once. Qwen and SmolLM2 need no login.
- A 270M model trains in a few minutes on an M-series Mac.

Score the trained model. `mlx_lm.server` speaks the same API as llama-server, so stop
llama-server first and run:

```bash
mlx_lm.server --model google/gemma-3-270m-it --adapter-path data/adapters/gemma3-270m --port 8080
npm run eval -- --label gemma3-270m-trained --split test    # in another window, in server/
```

`--split test` scores only the workouts the model never trained on. With a handful of
examples that is only one or two workouts, so treat the number as a smoke test; aim for
100+ imports before trusting it, and 1,000 to 2,000 before shipping. MLX ignores the JSON
schema that llama-server enforces, so a trained model has to learn the format itself.

For the phone the trained model is later fused (`mlx_lm.fuse`) and converted to a 4-bit GGUF
file with llama.cpp's `convert_hf_to_gguf.py`. Check the training-data wording in Anthropic's
commercial terms before training on Claude's answers.
