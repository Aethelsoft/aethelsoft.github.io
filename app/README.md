# Aethelsoft AI

A Gemini-style chat app. Layout from your wireframe, but with no side bar: a top bar (New chat, Code mode, Skills, Chats, Settings, Sign in), a greeting with suggestion cards, a reply bar, and a settings panel on the right.

## Run
```bash
export ANTHROPIC_API_KEY=sk-ant-...   # without it: demo mode
node server.js                         # Node 18+, nothing to install
# open http://localhost:3000
```
Env: `PORT`, `MODEL`, `MAX_PER_HOUR` (per-IP limit, default 60), `MOCK=1`.

## Features
- **Treasures**: saved custom assistants (name + instructions). Pick one to chat with it.
- **Skills**: toggleable style rules. **Code mode**: programmer-style answers.
- **Personal Intelligence, Location, Import memory**: background the AI can use. **Avatar**, **Theme**, **Activity**, **Data and privacy** (export / delete).
- Chats and settings live in this browser only (localStorage).

## Notes
- The API key stays on the server; the browser sends only plain settings and the server builds the system prompt.
- Model replies are rendered as text, never as HTML.
- Not built yet: sign-in/accounts, attachments, public links, streaming replies. Add auth or a spending cap before putting it online.
- To use your own model, change the single `fetch` in `chat()` in `server.js`.

## Automate
Automate sends your saved instructions to the AI as a new chat, when you press Run or on a schedule (every day or every Monday at a time you pick).
Scheduled runs only happen while this page is open in a browser tab. Automations are stored in this browser only.
