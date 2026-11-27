# Aethelsoft

A small Chromium-based browser (Electron). The layout follows a hand-drawn wireframe: no side bar, a single toolbar, and a home page with a search bar, a title card and an Apps box.

**Toolbar, left to right:** extensions, back / forward, address bar, refresh, more options (⋯), then private tab, AI tools and account.

- **Extensions:** lists loaded extensions and can load an unpacked one from a folder. Electron supports only part of the Chrome extension API, and the Chrome Web Store can't be used.
- **⋯ menu:** new tab, new private tab, bookmark this page, bookmarks, history, clear history, zoom, developer tools, settings, about.
- **Private tab:** uses an in-memory session (nothing is saved, no history) and is marked with a purple dot.
- **AI tools:** opens the Aethelsoft AI panel on the right. It is closed until you ask for it (Ctrl/Cmd+Shift+K) and the × closes it again.
- **Account:** opens `aethelsoft://signup`.
- **Home page (`aethelsoft://home`):** search bar, title card, and an Apps box with ChatGPT, Messenger, WhatsApp, Telegram, Instagram, YouTube and Spotify. Each opens in a new tab. Their icons are fetched from each site once and cached; until then you see a letter tile.

- **Aethelsoft AI** is the assistant in the side panel; it runs on Claude from Anthropic, so it needs an Anthropic API key.
- **Ask mode** (read-only): summarize the page, explain it, answer questions about it.
- **Agent mode**: Claude can scroll, click, type and navigate to get a task done. Every action asks for your approval first.

## Run it

You need Node.js 18+ and an Anthropic API key (https://console.anthropic.com).

```bash
cd browser
npm install
npm start
```

Open the gear icon in the side panel and paste your API key (or set the `ANTHROPIC_API_KEY` environment variable before `npm start`).

Shortcuts: Ctrl/Cmd+T new tab, Ctrl/Cmd+W close tab, Ctrl/Cmd+L address bar, Ctrl/Cmd+Shift+K toggle the Claude panel.

## How it works

| File | Job |
| --- | --- |
| `main.js` | Window, tabs (one `WebContentsView` per tab), settings, approval dialogs, IPC |
| `pages.js` | Built-in pages served at `aethelsoft://home`, `aethelsoft://bookmarks`, `aethelsoft://history`, `aethelsoft://signup` and `aethelsoft://about` |
| `account-server/` | Separate server that creates `you@aethelsoft.com`-style Google Workspace mailboxes. See its README |
| `preload.js` | The only bridge between the browser UI and the main process |
| `agent.js` | The agent loop: calls the Claude Messages API with tools, runs them, repeats |
| `tools.js` | `get_page`, `click`, `type_text`, `scroll`, `navigate`, `go_back` implemented on the active tab |
| `renderer/` | Tab strip, toolbar and the AI tools panel |

`get_page` returns the page's visible text plus a numbered list of interactive elements. Claude refers to elements by that number when it clicks or types.

## Safety design

- Web pages run sandboxed with no Node access and no preload script.
- Page text is wrapped in `<untrusted_page_content>` and the system prompt tells Claude to treat it as data, not instructions (prompt-injection defence). This reduces the risk but cannot remove it, so keep approvals on when browsing unfamiliar sites.
- Agent actions (click, type, navigate) show an Allow/Deny dialog. "Auto-approve" exists in settings but is off by default.
- The agent refuses to type into password and card-number fields.
- Only `http` and `https` URLs can be opened. Camera, mic, location and notification permissions are denied.
- The API key is encrypted with the OS keychain when available. Without one, it is stored in a chmod 600 file instead.

## Using your own model later

All model access goes through `callClaude` in `agent.js`. To swap in your own model, point it at any server that speaks a similar tool-calling chat API and adjust the request and response shapes.

## Ideas for next steps

- Stream responses token by token and render markdown
- Send a screenshot (`webContents.capturePage()`) alongside the text snapshot for visually complex pages
- Bookmarks, history, downloads and a persistent profile
- Per-site allowlist for agent actions
- Tests for the snapshot and tool scripts
