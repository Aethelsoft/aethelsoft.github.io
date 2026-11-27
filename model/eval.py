"""Ask a served model (any OpenAI-compatible endpoint) your test prompts and print the answers.
Usage: python eval.py --url http://localhost:8000 --model aethelsoft-merged prompts.txt   (one prompt per line)
"""
import argparse, json, urllib.request

ap = argparse.ArgumentParser()
ap.add_argument("prompts"); ap.add_argument("--url", default="http://localhost:8000"); ap.add_argument("--model", required=True)
a = ap.parse_args()
for p in [l.strip() for l in open(a.prompts, encoding="utf-8") if l.strip()]:
    req = urllib.request.Request(a.url.rstrip("/") + "/v1/chat/completions",
        data=json.dumps({"model": a.model, "messages": [{"role": "user", "content": p}], "max_tokens": 400}).encode(),
        headers={"content-type": "application/json"})
    out = json.load(urllib.request.urlopen(req, timeout=120))["choices"][0]["message"]["content"]
    print(f"\n### {p}\n{out}")
