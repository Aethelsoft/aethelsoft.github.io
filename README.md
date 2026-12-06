<p align="center"><img src="assets/logo.png" alt="Aethelsoft" width="320"></p>

# Aethelsoft

| Folder | What it is |
| --- | --- |
| `app/` | **Aethelsoft AI**: Gemini-style chat app (Treasures, Projects, Skills, Code mode, export). Zero dependencies: `node server.js` |
| `builder/` | **Aethelsoft Build**: describe an app in chat, get a live preview and the code |
| `model/` | Pipeline to fine-tune an open model into your own AI (QLoRA), then serve it |
| `browser/` | **Aethelsoft browser** (Electron) with the AI panel built in |
| `scripts/rename.sh` | Rename the product everywhere in one command |

## Quick start (chat app)
```bash
cd app
export ANTHROPIC_API_KEY=sk-ant-...   # or CUSTOM_MODEL_URL=... for your own model; without either it runs in demo mode
node server.js                         # Node 18+, then open http://localhost:3000
```
Each folder has its own README. Never commit API keys: `.env` is git-ignored.

## Status
Written and tested in a browser in demo mode. The Electron browser and the model training scripts have **not** been run end to end yet.

## Live chat on the website
The main page is the AI chat. The Console is at /console/, and /chat/ redirects to the main page. Served by GitHub Pages at https://aethelsoft.github.io/
It has no server: each visitor pastes their own Anthropic key under Settings → API key. The key is saved only in that visitor's browser and sent only to api.anthropic.com. No key is stored in the code.
