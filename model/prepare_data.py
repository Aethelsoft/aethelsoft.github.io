"""Validate chat data and split it into train/val.
Input : one or more .jsonl files, each line {"messages":[{"role":"user|assistant|system","content":"..."}, ...]}
Output: data/train.jsonl and data/val.jsonl
Usage : python prepare_data.py data/seed.jsonl more.jsonl --val 0.05
"""
import argparse, json, random, sys

ROLES = {"system", "user", "assistant"}

def check(rec, where):
    m = rec.get("messages")
    if not isinstance(m, list) or len(m) < 2:
        return f"{where}: needs a 'messages' list with at least 2 turns"
    for t in m:
        if not isinstance(t, dict) or t.get("role") not in ROLES or not isinstance(t.get("content"), str) or not t["content"].strip():
            return f"{where}: bad turn {str(t)[:60]!r}"
    if m[-1]["role"] != "assistant":
        return f"{where}: last turn must be the assistant's answer"
    return None

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="+")
    ap.add_argument("--val", type=float, default=0.05)
    ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()
    good, bad, seen = [], [], set()
    for f in a.files:
        for i, line in enumerate(open(f, encoding="utf-8"), 1):
            if not line.strip():
                continue
            try:
                rec = json.loads(line)
            except json.JSONDecodeError:
                bad.append(f"{f}:{i}: not valid JSON"); continue
            err = check(rec, f"{f}:{i}")
            key = json.dumps(rec["messages"], sort_keys=True) if not err else None
            if err: bad.append(err)
            elif key in seen: bad.append(f"{f}:{i}: duplicate (skipped)")
            else: seen.add(key); good.append({"messages": rec["messages"]})
    for b in bad[:20]: print("skip:", b, file=sys.stderr)
    if not good: sys.exit("no valid examples")
    random.Random(a.seed).shuffle(good)
    n_val = min(len(good) - 1, max(1, int(len(good) * a.val))) if len(good) > 1 else 0
    val, train = good[:n_val], good[n_val:]
    for name, rows in (("train", train), ("val", val)):
        with open(f"data/{name}.jsonl", "w", encoding="utf-8") as out:
            for r in rows: out.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"ok: {len(train)} train, {len(val)} val, {len(bad)} skipped")

if __name__ == "__main__":
    main()
