"""Merge the LoRA adapter into the base model so it can be served as one model.
Usage: python merge.py --base Qwen/Qwen2.5-7B-Instruct --adapter out/aethelsoft-lora --out out/aethelsoft-merged
"""
import argparse, torch
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer

ap = argparse.ArgumentParser()
ap.add_argument("--base", required=True); ap.add_argument("--adapter", required=True); ap.add_argument("--out", required=True)
a = ap.parse_args()
m = AutoModelForCausalLM.from_pretrained(a.base, torch_dtype=torch.bfloat16, device_map="auto")
m = PeftModel.from_pretrained(m, a.adapter).merge_and_unload()
m.save_pretrained(a.out, safe_serialization=True)
AutoTokenizer.from_pretrained(a.base).save_pretrained(a.out)
print("merged model saved to", a.out)
