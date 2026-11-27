const $ = (sel) => document.querySelector(sel);

let mode = 'ask';
let busy = false;

/* ------------------------------ tabs & nav ------------------------------ */

function renderTabs(list) {
  const box = $('#tabs');
  box.replaceChildren();
  for (const t of list) {
    const el = document.createElement('div');
    el.className = 'tab' + (t.active ? ' active' : '') + (t.priv ? ' priv' : '');
    const title = document.createElement('span');
    title.className = 'ttl';
    title.textContent = (t.loading ? '… ' : '') + t.title;
    const x = document.createElement('button');
    x.className = 'x';
    x.textContent = '×';
    x.title = 'Close tab';
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      api.closeTab(t.id);
    });
    el.addEventListener('click', () => api.activateTab(t.id));
    el.append(title, x);
    box.append(el);
  }
  const active = list.find((t) => t.active);
  if (active) {
    $('#back').disabled = !active.canBack;
    $('#forward').disabled = !active.canForward;
    if (document.activeElement !== $('#address')) $('#address').value = active.url;
  }
}

api.onTabs(renderTabs);
api.onFocusAddress(() => {
  $('#address').focus();
  $('#address').select();
});

$('#newtab').addEventListener('click', () => api.newTab());
$('#back').addEventListener('click', () => api.back());
$('#forward').addEventListener('click', () => api.forward());
$('#reload').addEventListener('click', () => api.reload());
$('#ext').addEventListener('click', () => api.extensionsMenu());
$('#more').addEventListener('click', () => api.moreMenu());
$('#incog').addEventListener('click', () => api.newPrivateTab());
$('#account').addEventListener('click', () => api.go('aethelsoft://signup'));
$('#aitools').addEventListener('click', () => api.togglePanel());
$('#close-panel').addEventListener('click', () => api.setPanel(false));
$('#address').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    api.go(e.target.value);
    e.target.blur();
  }
});
$('#address').addEventListener('focus', (e) => e.target.select());

api.onPanel(({ open }) => {
  $('#panel').classList.toggle('hidden', !open);
  $('#aitools').classList.toggle('on', open);
  if (open) $('#prompt').focus();
});
api.onOpenSettings(() => openSettings());

/* ------------------------------- AI panel ------------------------------- */

function addMsg(kind, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + kind;
  el.textContent = text; // textContent on purpose: model output is never parsed as HTML
  const box = $('#messages');
  box.append(el);
  box.scrollTop = box.scrollHeight;
}

function setBusy(b) {
  busy = b;
  $('#send').hidden = b;
  $('#stop').hidden = !b;
  $('#prompt').disabled = b;
  if (!b) $('#prompt').focus();
}

function send(text) {
  text = text.trim();
  if (!text || busy) return;
  addMsg('user', text);
  $('#prompt').value = '';
  setBusy(true);
  api.agentRun({ text, mode });
}

api.onAgent((e) => {
  if (e.type === 'text') addMsg('assistant', e.text);
  else if (e.type === 'tool') addMsg('tool', e.text);
  else if (e.type === 'error') addMsg('error', e.text);
  else if (e.type === 'done') setBusy(false);
});

$('#composer').addEventListener('submit', (e) => {
  e.preventDefault();
  send($('#prompt').value);
});
$('#prompt').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    send($('#prompt').value);
  }
});
$('#stop').addEventListener('click', () => api.agentStop());
$('#reset').addEventListener('click', () => {
  api.agentReset();
  $('#messages').replaceChildren();
  setBusy(false);
});

for (const chip of document.querySelectorAll('.chip')) {
  chip.addEventListener('click', () => send(chip.dataset.q));
}

for (const btn of document.querySelectorAll('.modes button')) {
  btn.addEventListener('click', () => {
    mode = btn.dataset.mode;
    document.querySelectorAll('.modes button').forEach((b) => b.classList.toggle('on', b === btn));
    $('#prompt').placeholder =
      mode === 'agent'
        ? 'Tell me what to do on the web… (I will ask before acting)'
        : 'Ask about this page…';
  });
}

/* ------------------------------- settings ------------------------------- */

async function openSettings() {
  const s = await api.getSettings();
  $('#s-model').value = s.model;
  $('#s-auto').checked = s.autoApprove;
  $('#s-key').value = '';
  $('#s-key').placeholder = s.hasKey ? '•••••• saved (leave empty to keep)' : 'sk-ant-…';
  $('#s-keynote').textContent = s.keyFromEnv
    ? 'Using the ANTHROPIC_API_KEY environment variable.'
    : s.keyEncrypted
      ? 'Your key is stored encrypted with your OS keychain.'
      : 'No OS keychain available: your key is stored in a private (chmod 600) file, not encrypted.';
  $('#settings').hidden = false;
}

$('#gear').addEventListener('click', openSettings);
$('#s-close').addEventListener('click', () => ($('#settings').hidden = true));
$('#s-save').addEventListener('click', async () => {
  await api.setSettings({
    model: $('#s-model').value,
    autoApprove: $('#s-auto').checked,
    apiKey: $('#s-key').value,
  });
  $('#settings').hidden = true;
  addMsg('tool', 'Settings saved.');
});
$('#s-clear').addEventListener('click', async () => {
  await api.setSettings({ model: $('#s-model').value, autoApprove: $('#s-auto').checked, clearKey: true });
  await openSettings();
});

(async () => {
  const s = await api.getSettings();
  if (!s.hasKey) {
    addMsg('assistant', 'Welcome to Aethelsoft! Open settings (⚙ here, or ⋯ then Settings) and add your Anthropic API key, then ask me anything about the page you are viewing.');
  }
})();
