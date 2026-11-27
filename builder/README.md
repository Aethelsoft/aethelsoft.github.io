# Aethelsoft Build

Describe an app in chat; the AI writes the files and you see a live preview. Edit code, ask for changes, download the result.

## Run
```bash
export ANTHROPIC_API_KEY=sk-ant-...   # without it the app runs in demo mode
node server.js                         # Node 18+, no npm install needed
# open http://localhost:3000
```
Env: `PORT`, `MODEL` (default claude-sonnet-5-5), `MAX_PER_HOUR` (per-IP limit, default 60), `MOCK=1` to force demo mode.

## How it works
- `server.js`: serves `public/` and `POST /api/chat`, which forwards the conversation to the Anthropic Messages API. The key stays on the server.
- `public/app.js`: sends your prompt plus the current files, parses `<file path="...">` blocks from the reply, and shows them in the preview (a sandboxed iframe with no access to the page) and Code tab.
- To use your own model later, change the one `fetch` call in `chat()` in `server.js`.

## Before putting it online
Add sign-in or a spending cap: anyone who can open the page can spend your API credit. The built-in per-IP limit is only a basic guard.
