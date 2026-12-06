const $ = (s) => document.querySelector(s);
const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el[k] = v;
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
};
// Same storage as the chat page, so the API key is shared between them.
const load = (k, d) => { try { const v = localStorage.getItem('aq.' + k); return v ? JSON.parse(v) : d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem('aq.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } };
const MODELS = ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'];

async function call({ model, system, messages, max = 1000 }) {
  const key = load('apikey', '');
  if (!key) throw new Error('Add your API key first (Generate API key in the menu).');
  const body = { model, max_tokens: max, messages };
  if (system) body.system = system;
  let r;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify(body),
    });
  } catch { throw new Error('Could not reach the API. Check your internet connection.'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error('That API key was not accepted. Check it under Add API key.');
  if (!r.ok) throw new Error((j.error && j.error.message) || ('Request failed (' + r.status + ').'));
  return j;
}
const textOf = (j) => (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');

const views = {
  key: { title: 'Generate API key', lede: 'Create an Anthropic API key on the Anthropic Console, then paste it here. It is saved only in this browser.', build() {
    const k = h('input', { type: 'password', placeholder: 'sk-ant-…', autocomplete: 'off' });
    const has = !!load('apikey', '');
    return [
      h('p', { class: 'muted' }, has ? 'A key is saved in this browser. The chat page uses the same key.' : 'Paste your Anthropic API key. It is saved only in this browser.'),
      h('a', { class: 'card', href: 'https://platform.claude.com/keys/api-keys', target: '_blank', rel: 'noopener' },
        h('b', {}, 'Open the Anthropic Console to create a key'),
        h('p', { class: 'muted' }, 'Aethelsoft cannot create a key for you. Anthropic creates keys on its own site.')),
      h('ol', { class: 'steps' },
        h('li', {}, 'Sign in at platform.claude.com, then open API keys.'),
        h('li', {}, 'Click Create key, name it, and create it.'),
        h('li', {}, 'Copy the key (it starts with sk-ant-) and paste it below.')),
      h('label', {}, 'API key', k),
      h('div', { class: 'row' },
        h('button', { class: 'primary', onclick: () => { if (k.value.trim()) { save('apikey', k.value.trim()); show('key'); } } }, 'Save key'),
        ...(has ? [h('button', { onclick: () => { save('apikey', ''); show('key'); } }, 'Remove key')] : [])),
    ];
  } },
  build: { title: 'Build AI agent', lede: 'An agent is a saved model with its own instructions. Give it a name and rules, then run it from Agents.', build() {
    const name = h('input', { type: 'text', maxLength: 60, placeholder: 'e.g. Support helper' });
    const model = h('select', {}, ...MODELS.map((m) => h('option', { value: m }, m)));
    const sys = h('textarea', { rows: 8, maxLength: 8000, placeholder: 'What this agent does, its tone and its rules.' });
    return [
      h('p', { class: 'muted' }, 'An agent is a saved model with instructions. Run it from Agents.'),
      h('label', {}, 'Name', name), h('label', {}, 'Model', model), h('label', {}, 'Instructions', sys),
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => {
        if (name.value.trim() && sys.value.trim()) {
          const a = load('agents', []);
          a.push({ name: name.value.trim(), model: model.value, system: sys.value.trim() });
          save('agents', a); show('agents');
        }
      } }, 'Create agent')),
    ];
  } },
  agents: { title: 'Agents', lede: 'Your saved agents. Open one and send it a message.', build() {
    const list = load('agents', []);
    if (!list.length) return [h('p', { class: 'muted' }, 'No agents yet. Use Build AI agent to create one.')];
    return list.map((a, i) => h('div', { class: 'card' },
      h('b', {}, a.name), h('span', { class: 'muted' }, ' · ' + a.model),
      h('p', { class: 'muted' }, a.system.slice(0, 160) + (a.system.length > 160 ? '…' : '')),
      h('div', { class: 'row' },
        h('button', { class: 'primary', onclick: () => runAgent(i) }, 'Run'),
        h('button', { onclick: () => { const x = load('agents', []); x.splice(i, 1); save('agents', x); show('agents'); } }, 'Delete'))));
  } },
  messages: { title: 'Messages', lede: 'Send one message to any model and see the reply and the raw response.', build() {
    const model = h('select', {}, ...MODELS.map((m) => h('option', { value: m }, m)));
    const sys = h('textarea', { rows: 3, placeholder: 'System prompt (optional)' });
    const msg = h('textarea', { rows: 5, placeholder: 'Your message' });
    const max = h('input', { type: 'number', value: 1000, min: 1, max: 8000 });
    const out = h('div', { class: 'out' });
    const raw = h('pre', { class: 'out small' });
    const go = h('button', { class: 'primary', onclick: async () => {
      if (!msg.value.trim()) return;
      go.disabled = true; out.textContent = 'Thinking…'; raw.textContent = '';
      try {
        const j = await call({ model: model.value, system: sys.value.trim() || undefined, messages: [{ role: 'user', content: msg.value.trim() }], max: Number(max.value) || 1000 });
        out.textContent = textOf(j); raw.textContent = JSON.stringify(j, null, 2);
      } catch (e) { out.textContent = e.message; }
      finally { go.disabled = false; }
    } }, 'Run');
    return [h('label', {}, 'Model', model), h('label', {}, 'System prompt', sys), h('label', {}, 'Message', msg),
      h('label', {}, 'Max tokens', max), h('div', { class: 'row' }, go), out, h('p', { class: 'muted' }, 'Raw response'), raw];
  } },
  plugins: { title: 'Plugins', lede: 'Every feature on Aethelsoft AI, and the plugins you saved in the chat.', build() {
    const built = [
      ['Code mode', 'Makes the AI answer like a programmer. Turn it on in the chat sidebar.'],
      ['Skills', 'Short rules that change how the AI answers. Turn them on or off.'],
      ['Projects', 'Shared instructions for related chats.'],
      ['Artifacts', 'Code the AI wrote in your saved chats, in one place.'],
      ['Plugins', 'Extra abilities you add in the chat. Your own plugins are listed below.'],
      ['Connectors', 'Links to your apps. The AI knows they exist but cannot sign in from this page.'],
      ['Env', 'Choose the model that answers your messages.'],
      ['Customise', 'Your name, avatar, theme, treasures and personal details.'],
      ['Export', 'Download a chat as HTML for Odoo, Markdown or JSON.'],
    ];
    const mine = load('plugins', []);
    return [
      h('h2', {}, 'Built in'),
      ...built.map(([t, d]) => h('div', { class: 'card' }, h('b', {}, t), h('p', { class: 'muted' }, d))),
      h('h2', {}, 'Your plugins'),
      ...(mine.length
        ? mine.map((p) => h('div', { class: 'card' }, h('b', {}, p.name), h('span', { class: 'muted' }, p.on ? ' · on' : ' · off'), h('p', { class: 'muted' }, p.detail || 'No description')))
        : [h('p', { class: 'muted' }, 'No plugins yet. Add one in the chat under Plugins.')]),
    ];
  } },
  resources: { title: 'Resources', lede: 'Links for keys, documentation, pricing and the chat page.', build() {
    return [
      ['Anthropic Console', 'https://console.anthropic.com', 'Create keys and see usage'],
      ['API documentation', 'https://docs.claude.com', 'How the Messages API works'],
      ['Pricing', 'https://www.anthropic.com/pricing', 'What each model costs'],
      ['Aethelsoft AI chat', '../', 'The AI chat page on this site'],
    ].map(([t, u, d]) => h('a', { class: 'card', href: u, target: '_blank', rel: 'noopener' }, h('b', {}, t), h('span', { class: 'muted' }, ' — ' + d)));
  } },
};

function show(t) {
  document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  const V = views[t];
  $('#title').textContent = V.title;
  $('#lede').textContent = V.lede || '';
  $('#view').replaceChildren(...V.build());
}

function runAgent(i) {
  const a = load('agents', [])[i];
  if (!a) return show('agents');
  const input = h('textarea', { rows: 4, placeholder: 'Message for ' + a.name });
  const out = h('div', { class: 'out' });
  const go = h('button', { class: 'primary', onclick: async () => {
    if (!input.value.trim()) return;
    go.disabled = true; out.textContent = 'Thinking…';
    try {
      const j = await call({ model: a.model, system: a.system, messages: [{ role: 'user', content: input.value.trim() }] });
      out.textContent = textOf(j);
    } catch (e) { out.textContent = e.message; }
    finally { go.disabled = false; }
  } }, 'Send');
  $('#title').textContent = a.name;
  $('#view').replaceChildren(h('p', { class: 'muted' }, a.model), input,
    h('div', { class: 'row' }, go, h('button', { onclick: () => show('agents') }, 'Back')), out);
}

document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => show(b.dataset.tab); });
show(load('apikey', '') ? 'agents' : 'key');
