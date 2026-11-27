const $ = (s) => document.querySelector(s);
let files = {};            // path -> contents
let current = 'index.html';
let history = [];          // chat turns sent to the server
let busy = false;

function bundle() {
  // Inline style.css / script.js into index.html so the sandboxed preview is self-contained.
  let html = files['index.html'] || '<p style="font-family:sans-serif;padding:20px">Nothing to preview yet.</p>';
  html = html.replace(/<link[^>]*href=["']([^"']+)["'][^>]*>/gi, (m, h) =>
    files[h] !== undefined && /stylesheet/i.test(m) ? `<style>${files[h]}</style>` : m);
  html = html.replace(/<script([^>]*)src=["']([^"']+)["']([^>]*)><\/script>/gi, (m, a, h, b) =>
    files[h] !== undefined ? `<script${a}${b}>${files[h].replace(/<\/script/gi, '<\\/script')}</script>` : m);
  return html;
}

function refresh() {
  $('#frame').srcdoc = bundle();
  const ul = $('#files');
  ul.replaceChildren();
  for (const p of Object.keys(files)) {
    const li = document.createElement('li');
    li.textContent = p;
    li.className = p === current ? 'on' : '';
    li.onclick = () => { current = p; refresh(); };
    ul.append(li);
  }
  if (!(current in files)) current = Object.keys(files)[0] || '';
  $('#editor').value = files[current] || '';
}

function add(kind, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + kind;
  el.textContent = text; // never parsed as HTML
  $('#log').append(el);
  $('#log').scrollTop = $('#log').scrollHeight;
  return el;
}

function parse(text) {
  const re = /<file path="([^"]+)">\n?([\s\S]*?)<\/file>/g;
  const got = {};
  let m;
  while ((m = re.exec(text))) {
    const p = m[1].replace(/^\/+/, '');
    if (/^[\w.\-\/]{1,80}$/.test(p) && !p.includes('..')) got[p] = m[2];
  }
  return { got, say: text.replace(re, '').trim() };
}

async function send(text, planOnly) {
  text = text.trim();
  if (!text || busy) return;
  $('#home').hidden = true; $('#work').hidden = false; $('#new').hidden = false;
  busy = true; $('#send').disabled = true;
  add('user', text);
  // Tell the model about the current files so edits build on them.
  const state = Object.keys(files).length
    ? '\n\n[Current files]\n' + Object.entries(files).map(([p, c]) => `<file path="${p}">\n${c}\n</file>`).join('\n')
    : '';
  history.push({ role: 'user', content: (planOnly ? '[Plan mode] ' : '') + text + state });
  const wait = add('note', 'Thinking…');
  try {
    const r = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: history }) });
    const j = await r.json();
    wait.remove();
    if (!r.ok) throw new Error(j.error || 'Something went wrong.');
    const { got, say } = parse(j.text);
    history[history.length - 1].content = (planOnly ? '[Plan mode] ' : '') + text; // don't resend old file dumps
    history.push({ role: 'assistant', content: say || 'Done.' });
    if (say) add('ai', say);
    const names = Object.keys(got);
    if (names.length && !planOnly) {
      Object.assign(files, got);
      current = names.includes('index.html') ? 'index.html' : names[0];
      add('note', 'Updated: ' + names.join(', '));
      refresh();
    }
  } catch (e) {
    wait.remove();
    history.pop();
    add('err', e.message);
  } finally {
    busy = false; $('#send').disabled = false; $('#prompt').focus();
  }
}

$('#hero-form').onsubmit = (e) => { e.preventDefault(); const t = $('#hero-prompt').value; send(t, false); };
$('#plan').onclick = () => send($('#hero-prompt').value, true);
$('#form').onsubmit = (e) => { e.preventDefault(); const t = $('#prompt').value; $('#prompt').value = ''; send(t, $('#plan-mode').checked); };
for (const ta of [$('#hero-prompt'), $('#prompt')]) {
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ta.form.requestSubmit(); } });
}
for (const b of document.querySelectorAll('#chips button')) b.onclick = () => send(b.dataset.q, false);

$('#t-prev').onclick = () => { $('#t-prev').classList.add('on'); $('#t-code').classList.remove('on'); $('#frame').hidden = false; $('#code').hidden = true; };
$('#t-code').onclick = () => { $('#t-code').classList.add('on'); $('#t-prev').classList.remove('on'); $('#frame').hidden = true; $('#code').hidden = false; refresh(); };
$('#run').onclick = () => { if (current) { files[current] = $('#editor').value; $('#frame').srcdoc = bundle(); } };
$('#new').onclick = () => { files = {}; history = []; current = 'index.html'; $('#log').replaceChildren(); $('#frame').srcdoc = ''; $('#work').hidden = true; $('#home').hidden = false; $('#new').hidden = true; $('#hero-prompt').value = ''; };
$('#dl').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bundle()], { type: 'text/html' }));
  a.download = 'app.html';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
