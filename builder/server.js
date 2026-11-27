// Aethelsoft Build: tiny zero-dependency server.
// Serves the UI and proxies chat requests to the Anthropic Messages API,
// so the API key stays on the server and never reaches the browser.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const API_KEY = process.env.ANTHROPIC_API_KEY || '';
const MODEL = process.env.MODEL || 'claude-sonnet-5-5';
const MOCK = process.env.MOCK === '1' || !API_KEY; // no key -> demo mode
const PUBLIC = path.join(__dirname, 'public');
const MAX_BODY = 400 * 1024;

const SYSTEM = `You are Aethelsoft Build, an AI that builds small web apps from a chat conversation, like a helpful, friendly assistant.
Rules:
- Reply with one or two short sentences explaining what you built or changed.
- Then output EVERY file you create or change in full, each in this exact form:
<file path="index.html">
...full file contents...
</file>
- Use only plain HTML, CSS and JavaScript in files named index.html, style.css and script.js (add more files only if needed). No build step, no npm, no external network calls except public CDN libraries loaded with <script src> when really useful.
- index.html must link style.css and script.js with relative paths.
- Make it responsive, accessible and good-looking by default.
- When the user asks for a change, return the complete updated versions of the files you touch.
- If the user only asks a question, answer in plain text with no <file> blocks.
- The "Plan" mode means: do not write files; outline the plan in a short bullet list.`;

const MOCK_REPLY = `Demo mode (no API key set): here is a sample counter app. Set ANTHROPIC_API_KEY on the server to get real answers.
<file path="index.html">
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Counter</title><link rel="stylesheet" href="style.css"></head>
<body><main><h1>Counter</h1><p id="n">0</p>
<div><button id="dec">-</button><button id="inc">+</button></div></main>
<script src="script.js"></script></body></html>
</file>
<file path="style.css">
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#111114;color:#f3f3f5;font-family:system-ui,sans-serif}
main{text-align:center}#n{font-size:72px;margin:8px 0}
button{width:56px;height:56px;margin:4px;font-size:24px;border:0;border-radius:14px;background:#6d5efc;color:#fff;cursor:pointer}
</file>
<file path="script.js">
let n = 0;
const out = document.getElementById('n');
document.getElementById('inc').onclick = () => (out.textContent = ++n);
document.getElementById('dec').onclick = () => (out.textContent = --n);
</file>`;

const hits = new Map(); // ip -> [timestamps]
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 3600_000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > (Number(process.env.MAX_PER_HOUR) || 60);
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Keep only well-formed {role, content:string} turns, alternating, starting with user.
function cleanMessages(raw) {
  const out = [];
  for (const m of Array.isArray(raw) ? raw.slice(-30) : []) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') continue;
    const content = m.content.slice(0, 60000);
    if (!content.trim()) continue;
    if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += '\n\n' + content;
    else out.push({ role: m.role, content });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

async function chat(req, res) {
  if (limited(req.socket.remoteAddress || '')) return send(res, 429, { error: 'Too many requests. Try again later.' });
  let data;
  try {
    data = JSON.parse(await readBody(req));
  } catch {
    return send(res, 400, { error: 'Bad request.' });
  }
  const messages = cleanMessages(data.messages);
  if (!messages.length) return send(res, 400, { error: 'Say something first.' });
  if (MOCK) return send(res, 200, { text: MOCK_REPLY, mock: true });

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODEL, max_tokens: 8000, system: SYSTEM, messages }),
    });
    const j = await r.json();
    if (!r.ok) {
      console.error('API error', r.status, j && j.error && j.error.type);
      return send(res, 502, { error: 'The AI service returned an error. Please try again.' });
    }
    const text = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    send(res, 200, { text });
  } catch (e) {
    console.error('fetch failed', e.message);
    send(res, 502, { error: 'Could not reach the AI service.' });
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && url.pathname === '/api/chat') return chat(req, res);
    if (url.pathname === '/health') return send(res, 200, { ok: true, mock: MOCK });
    if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC + path.sep)) return send(res, 404, 'Not found', 'text/plain');
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, 'Not found', 'text/plain');
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      res.end(buf);
    });
  })
  .listen(PORT, () => console.log(`Aethelsoft Build on http://localhost:${PORT}  ${MOCK ? '(demo mode: no API key)' : '(model ' + MODEL + ')'}`));
