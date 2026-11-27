"""QLoRA fine-tune of an open chat model on data/train.jsonl.
Needs a CUDA GPU (24 GB is enough for a 7-8B model; use a bigger GPU, or several, for 70B).
Usage: python train_lora.py --base Qwen/Qwen2.5-7B-Instruct --out out/aethelsoft-lora
"""
import argparse, torch
from datasets import load_dataset
from peft import LoraConfig
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig
from trl import SFTConfig, SFTTrainer

ap = argparse.ArgumentParser()
ap.add_argument("--base", default="Qwen/Qwen2.5-7B-Instruct", help="any open chat model on Hugging Face")
ap.add_argument("--out", default="out/aethelsoft-lora")
ap.add_argument("--epochs", type=float, default=3)
ap.add_argument("--lr", type=float, default=2e-4)
ap.add_argument("--max_len", type=int, default=2048)
ap.add_argument("--rank", type=int, default=16)
a = ap.parse_args()

tok = AutoTokenizer.from_pretrained(a.base)
if tok.pad_token is None:
    tok.pad_token = tok.eos_token

model = AutoModelForCausalLM.from_pretrained(
    a.base,
    quantization_config=BitsAndBytesConfig(
        load_in_4bit=True, bnb_4bit_quant_type="nf4",
        bnb_4bit_compute_dtype=torch.bfloat16, bnb_4bit_use_double_quant=True),
    device_map="auto",
)

data = load_dataset("json", data_files={"train": "data/train.jsonl", "validation": "data/val.jsonl"})

cfg = SFTConfig(
    output_dir=a.out, num_train_epochs=a.epochs, learning_rate=a.lr,
    per_device_train_batch_size=2, gradient_accumulation_steps=8,
    lr_scheduler_type="cosine", warmup_ratio=0.03, bf16=True,
    logging_steps=10, eval_strategy="epoch", save_strategy="epoch",
    max_length=a.max_len, gradient_checkpointing=True, report_to="none",
)
lora = LoraConfig(r=a.rank, lora_alpha=2 * a.rank, lora_dropout=0.05, task_type="CAUSAL_LM",
                  target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"])

trainer = SFTTrainer(model=model, args=cfg, train_dataset=data["train"], eval_dataset=data["validation"],
                     peft_config=lora, processing_class=tok)
trainer.train()
trainer.save_model(a.out)
tok.save_pretrained(a.out)
print("saved adapter to", a.out)
