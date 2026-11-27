# Aethelsoft model: fine-tune an open model into your own AI

You do not train a model from nothing. You start from a strong open model and teach it your data and style (QLoRA fine-tuning). The result is a model you own, which Aethelsoft AI can use instead of Claude.

## 1. Get data (this decides the quality)
Write chat examples as JSON lines, like `data/seed.jsonl`:
`{"messages":[{"role":"user","content":"..."},{"role":"assistant","content":"..."}]}`
- Aim for 1,000+ good examples for style/behaviour; many thousands for new skills.
- Only use data you have the right to use (your own writing, licensed or open datasets).
- `data/seed.jsonl` has 4 samples only. It proves the pipeline works; it will not make a good model.

```bash
python prepare_data.py data/seed.jsonl my_data.jsonl   # validates, removes duplicates, writes data/train.jsonl + val.jsonl
```

## 2. Rent a GPU
RunPod, Lambda, Vast.ai or Google Colab Pro/Cloud. A 24 GB GPU (e.g. RTX 4090) fits a 7-8B model with QLoRA. 70B-class models need 80 GB or more (or several GPUs). Copy this folder there.

## 3. Train
```bash
pip install -r requirements.txt
python train_lora.py --base Qwen/Qwen2.5-7B-Instruct --out out/aethelsoft-lora
python merge.py --base Qwen/Qwen2.5-7B-Instruct --adapter out/aethelsoft-lora --out out/aethelsoft-merged
```
Check the base model's licence before commercial use. Any open chat model on Hugging Face works; newer or larger ones give better results.

## 4. Serve it
```bash
pip install vllm
vllm serve out/aethelsoft-merged --served-model-name aethelsoft-merged --port 8000
python eval.py --model aethelsoft-merged prompts.txt      # eyeball the answers
```

## 5. Plug it into Aethelsoft AI
In `app/`, point the server at your model (any OpenAI-compatible URL, over HTTPS in production):
```bash
CUSTOM_MODEL_URL=https://your-gpu-host:8000 CUSTOM_MODEL_NAME=aethelsoft-merged node server.js
```

## Status
Written and syntax-checked here, but NOT run end to end: this workspace has no GPU or network, so the training scripts have not been executed. Library versions move quickly; if `trl`/`peft` complain about an argument, check their current docs. The data tool and the server hookup were tested.
