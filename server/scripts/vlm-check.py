"""
Runs a trained vision model straight from Python, with exactly the prompt it was trained on,
to tell a bad model from a bad test setup (mlx_vlm.server).

  python scripts/vlm-check.py --model HuggingFaceTB/SmolVLM-500M-Instruct \
      --adapter data/adapters/smolvlm-500m --data data/training-vision/train.jsonl --n 2

Prints what the model writes for the first N rows next to the answer it trained on.
"""
import argparse
import json

from mlx_vlm import apply_chat_template, generate, load

p = argparse.ArgumentParser()
p.add_argument("--model", required=True)
p.add_argument("--adapter", default=None)
p.add_argument("--data", default="data/training-vision/train.jsonl")
p.add_argument("--n", type=int, default=2)
args = p.parse_args()

model, processor = load(args.model, adapter_path=args.adapter)
rows = [json.loads(line) for line in open(args.data) if line.strip()][: args.n]
for i, row in enumerate(rows, 1):
    images = row["images"]
    messages = [m for m in row["messages"] if m["role"] != "assistant"]
    expected = next(m["content"] for m in row["messages"] if m["role"] == "assistant")
    prompt = apply_chat_template(processor, model.config, messages, add_generation_prompt=True, num_images=len(images))
    out = generate(model, processor, prompt, image=images, max_tokens=1200, temperature=0.0, verbose=False)
    text = out.text if hasattr(out, "text") else str(out)
    print(f"\n#{i}\n  model:    {text[:400]}\n  expected: {expected[:400]}")
