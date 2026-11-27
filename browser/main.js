const {
  app,
  BrowserWindow,
  WebContentsView,
  Menu,
  ipcMain,
  dialog,
  safeStorage,
  session,
  protocol,
  net,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { runAgent } = require('./agent');
const { createToolRunner } = require('./tools');
const { renderPage } = require('./pages');

// aethelsoft:// is Aethelsoft's own address scheme for built-in pages.
// Must be registered before the app is ready.
protocol.registerSchemesAsPrivileged([{ scheme: 'aethelsoft', privileges: { standard: true, secure: true } }]);

const PANEL_W = 380; // AI tools panel (opens on the right, only when asked)
const TOP_H = 82; // tab strip (38) + toolbar (44)
const HOME = 'aethelsoft://home';
const DEFAULT_MODEL = 'claude-sonnet-5-5';
const PRIVATE_PARTITION = 'incognito'; // no "persist:" prefix, so it lives in memory only

// Shortcuts shown in the "Apps" box on the home page.
const APPS = [
  { id: 'chatgpt', name: 'ChatGPT', letter: 'C', url: 'https://chatgpt.com' },
  { id: 'messenger', name: 'Messenger', letter: 'M', url: 'https://www.messenger.com' },
  { id: 'whatsapp', name: 'WhatsApp', letter: 'W', url: 'https://web.whatsapp.com' },
  { id: 'telegram', name: 'Telegram', letter: 'T', url: 'https://web.telegram.org' },
  { id: 'instagram', name: 'Instagram', letter: 'I', url: 'https://www.instagram.com' },
  { id: 'youtube', name: 'YouTube', letter: 'Y', url: 'https://www.youtube.com' },
  { id: 'spotify', name: 'Spotify', letter: 'S', url: 'https://open.spotify.com' },
];

let win = null;
const tabs = new Map(); // id -> { id, view, priv }
let activeId = null;
let nextId = 1;
let panelOpen = false;
let abortCtl = null;
let chat = []; // conversation with the assistant (kept in memory only)
let appIcons = {}; // app id -> data: URL, cached on disk

/* ------------------------------ storage ------------------------------ */

const dataPath = (name) => path.join(app.getPath('userData'), name);

function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(dataPath(name), 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(name, data, mode) {
  try {
    fs.writeFileSync(dataPath(name), JSON.stringify(data, null, 2), mode ? { mode } : undefined);
  } catch {
    /* non-fatal */
  }
}

/* ------------------------------ settings ------------------------------ */

function loadSettings() {
  return { model: DEFAULT_MODEL, autoApprove: false, extensions: [], ...readJson('settings.json', {}) };
}

function saveSettings(s) {
  writeJson('settings.json', s, 0o600);
}

function getApiKey() {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  const s = loadSettings();
  if (s.keyEnc && safeStorage.isEncryptionAvailable()) {
    try {
      return safeStorage.decryptString(Buffer.from(s.keyEnc, 'base64'));
    } catch {
      /* fall through */
    }
  }
  return s.keyPlain || '';
}

function setApiKey(key) {
  const s = loadSettings();
  delete s.keyEnc;
  delete s.keyPlain;
  if (key) {
    if (safeStorage.isEncryptionAvailable()) {
      s.keyEnc = safeStorage.encryptString(key).toString('base64');
    } else {
      s.keyPlain = key; // file is chmod 600, but not encrypted (no OS keyring available)
    }
  }
  saveSettings(s);
}

/* -------------------------------- tabs -------------------------------- */

function normalizeUrl(input) {
  const t = String(input || '').trim();
  if (!t) return HOME;
  const scheme = t.match(/^([a-z][a-z0-9+.-]*):\/\//i);
  if (scheme) {
    return /^(https?|aethelsoft)$/i.test(scheme[1]) ? t : searchUrl(t);
  }
  if (/^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?([/?#].*)?$/i.test(t)) return 'https://' + t;
  return searchUrl(t);
}

function searchUrl(q) {
  return 'https://duckduckgo.com/?q=' + encodeURIComponent(q);
}

// Sites often refuse "Electron" browsers, so present as plain Chromium.
function stripUA(wc) {
  wc.setUserAgent(wc.getUserAgent().replace(/\s(Electron|aethelsoft)\/\S+/gi, ''));
}

const activeWC = () => tabs.get(activeId)?.view.webContents;

function sendTabs() {
  if (!win || win.isDestroyed()) return;
  try {
    const list = [...tabs.values()].map(({ id, view, priv }) => {
      const wc = view.webContents;
      return {
        id,
        priv,
        title: wc.getTitle() || 'New tab',
        url: wc.getURL(),
        loading: wc.isLoading(),
        canBack: wc.navigationHistory.canGoBack(),
        canForward: wc.navigationHistory.canGoForward(),
        active: id === activeId,
      };
    });
    win.webContents.send('tabs', list);
  } catch {
    /* a tab may be mid-destruction */
  }
}

function layoutViews() {
  const t = tabs.get(activeId);
  if (!t || !win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  const right = panelOpen ? PANEL_W : 0;
  t.view.setBounds({
    x: 0,
    y: TOP_H,
    width: Math.max(0, w - right),
    height: Math.max(0, h - TOP_H),
  });
}

function createTab(input, { priv = false } = {}) {
  const id = nextId++;
  // Web pages get NO preload script and no Node access.
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      ...(priv ? { partition: PRIVATE_PARTITION } : {}),
    },
  });
  const wc = view.webContents;
  stripUA(wc);
  tabs.set(id, { id, view, priv });
  if (!priv) {
    // Private tabs never write to history.
    wc.on('did-navigate', (_e, url) => addVisit(url, wc.getTitle()));
    wc.on('page-title-updated', (_e, title) => updateVisitTitle(wc.getURL(), title));
  }
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) createTab(url, { priv });
    return { action: 'deny' };
  });
  for (const ev of [
    'page-title-updated',
    'did-navigate',
    'did-navigate-in-page',
    'did-start-loading',
    'did-stop-loading',
  ]) {
    wc.on(ev, sendTabs);
  }
  wc.loadURL(normalizeUrl(input));
  activate(id);
  return id;
}

function activate(id) {
  if (!tabs.has(id)) return;
  const cur = tabs.get(activeId);
  if (cur) win.contentView.removeChildView(cur.view);
  activeId = id;
  win.contentView.addChildView(tabs.get(id).view);
  layoutViews();
  sendTabs();
}

function closeTab(id) {
  const t = tabs.get(id);
  if (!t) return;
  const ids = [...tabs.keys()];
  const idx = ids.indexOf(id);
  const wasActive = id === activeId;
  if (wasActive) win.contentView.removeChildView(t.view);
  tabs.delete(id);
  t.view.webContents.close();
  if (tabs.size === 0) {
    createTab(HOME);
    return;
  }
  if (wasActive) {
    activeId = null;
    activate(ids[idx + 1] ?? ids[idx - 1]);
  } else {
    sendTabs();
  }
}

function setPanel(open) {
  panelOpen = open;
  layoutViews();
  win.webContents.send('panel', { open: panelOpen });
}

/* ------------------------- history & bookmarks ------------------------- */

let visits = null;
let visitsTimer = null;

function loadVisits() {
  if (!visits) {
    const l = readJson('history.json', []);
    visits = Array.isArray(l) ? l : [];
  }
  return visits;
}

function flushVisits() {
  clearTimeout(visitsTimer);
  if (visits) writeJson('history.json', visits);
}

function saveVisitsSoon() {
  clearTimeout(visitsTimer);
  visitsTimer = setTimeout(flushVisits, 1500);
}

function addVisit(url, title) {
  if (!/^https?:/i.test(url)) return;
  const l = loadVisits();
  if (l[0]?.url === url) return;
  l.unshift({ url, title: title || url, time: Date.now() });
  if (l.length > 500) l.length = 500;
  saveVisitsSoon();
}

function updateVisitTitle(url, title) {
  const entry = loadVisits().find((v) => v.url === url);
  if (entry && title) {
    entry.title = title;
    saveVisitsSoon();
  }
}

async function clearHistory() {
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: ['Clear history', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    message: 'Clear all browsing history?',
  });
  if (response === 0) {
    visits = [];
    flushVisits();
  }
}

const loadBookmarks = () => {
  const list = readJson('bookmarks.json', []);
  return Array.isArray(list) ? list : [];
};

function bookmarkCurrentPage() {
  const wc = activeWC();
  const url = wc?.getURL() ?? '';
  const list = loadBookmarks();
  if (/^https?:/i.test(url) && !list.some((b) => b.url === url)) {
    list.push({ title: wc.getTitle() || url, url });
    writeJson('bookmarks.json', list);
  }
}

// Fetch each app's favicon once and cache it, so the home page shows real icons.
async function fetchAppIcons() {
  for (const a of APPS) {
    if (appIcons[a.id]) continue;
    try {
      const res = await net.fetch(new URL('/favicon.ico', a.url).href);
      const type = (res.headers.get('content-type') || '').split(';')[0];
      const buf = Buffer.from(await res.arrayBuffer());
      if (res.ok && type.startsWith('image/') && buf.length > 0 && buf.length < 300000) {
        appIcons[a.id] = `data:${type};base64,${buf.toString('base64')}`;
      }
    } catch {
      /* offline or blocked: the home page keeps the letter tile */
    }
  }
  writeJson('app-icons.json', appIcons);
}

/* ------------------------------ extensions ------------------------------ */

// Electron 33 exposes these on the session; newer versions on session.extensions.
const extApi = () => session.defaultSession.extensions || session.defaultSession;

async function loadSavedExtensions() {
  for (const dir of loadSettings().extensions || []) {
    try {
      await extApi().loadExtension(dir);
    } catch {
      /* folder moved or invalid: skip */
    }
  }
}

async function loadUnpackedExtension() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Choose an unpacked extension folder (the one that contains manifest.json)',
    properties: ['openDirectory'],
  });
  if (canceled || !filePaths[0]) return;
  const dir = filePaths[0];
  try {
    const ext = await extApi().loadExtension(dir);
    const s = loadSettings();
    s.extensions = [...new Set([...(s.extensions || []), dir])];
    saveSettings(s);
    dialog.showMessageBox(win, {
      type: 'info',
      message: `Loaded "${ext.name}"`,
      detail: 'Aethelsoft supports only part of the Chrome extension API, so some extensions may not work fully.',
    });
  } catch (err) {
    dialog.showErrorBox('Could not load extension', String(err.message || err));
  }
}

function removeExtension(ext) {
  try {
    extApi().removeExtension(ext.id);
  } catch {
    /* already gone */
  }
  const s = loadSettings();
  s.extensions = (s.extensions || []).filter((d) => path.resolve(d) !== path.resolve(ext.path));
  saveSettings(s);
}

function showExtensionsMenu() {
  let exts = [];
  try {
    exts = extApi().getAllExtensions();
  } catch {
    /* none */
  }
  const items = exts.length
    ? exts.map((e) => ({ label: `${e.name} ${e.version}`, submenu: [{ label: 'Remove', click: () => removeExtension(e) }] }))
    : [{ label: 'No extensions installed', enabled: false }];
  items.push({ type: 'separator' }, { label: 'Load unpacked extension…', click: loadUnpackedExtension });
  Menu.buildFromTemplate(items).popup({ window: win });
}

/* ------------------------------ more options ------------------------------ */

function showMoreMenu() {
  const zoom = (d) => {
    const wc = activeWC();
    if (wc) wc.setZoomLevel(d === 0 ? 0 : wc.getZoomLevel() + d);
  };
  Menu.buildFromTemplate([
    { label: 'New tab', accelerator: 'CmdOrCtrl+T', click: () => createTab(HOME) },
    { label: 'New private tab', accelerator: 'CmdOrCtrl+Shift+N', click: () => createTab(HOME, { priv: true }) },
    { type: 'separator' },
    { label: 'Bookmark this page', click: bookmarkCurrentPage },
    { label: 'Bookmarks', click: () => createTab('aethelsoft://bookmarks') },
    { label: 'History', click: () => createTab('aethelsoft://history') },
    { label: 'Clear browsing history…', click: clearHistory },
    { type: 'separator' },
    { label: 'Zoom in', click: () => zoom(0.5) },
    { label: 'Zoom out', click: () => zoom(-0.5) },
    { label: 'Reset zoom', click: () => zoom(0) },
    { label: 'Page developer tools', click: () => activeWC()?.openDevTools({ mode: 'detach' }) },
    { type: 'separator' },
    {
      label: 'Settings…',
      click: () => {
        setPanel(true);
        win.webContents.send('open-settings');
      },
    },
    { label: 'About Aethelsoft', click: () => createTab('aethelsoft://about') },
  ]).popup({ window: win });
}

/* ------------------------------- the agent ------------------------------ */

const emit = (e) => {
  if (win && !win.isDestroyed()) win.webContents.send('agent', e);
};

async function approve(description) {
  if (loadSettings().autoApprove) return true;
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: ['Allow', 'Deny'],
    defaultId: 1,
    cancelId: 1,
    title: 'Aethelsoft AI wants to act on this page',
    message: description,
    detail: `Page: ${activeWC()?.getURL() ?? ''}`,
  });
  return response === 0;
}

const runTool = createToolRunner({
  getWC: activeWC,
  navigate: (url) => activeWC()?.loadURL(normalizeUrl(url)),
  approve,
});

async function handleAgentRun({ text, mode }) {
  const key = getApiKey();
  if (!key) {
    emit({ type: 'error', text: 'Add your Anthropic API key in the settings (gear icon) first.' });
    emit({ type: 'done' });
    return;
  }
  abortCtl = new AbortController();
  try {
    await runAgent({
      apiKey: key,
      model: loadSettings().model || DEFAULT_MODEL,
      history: chat,
      userText: text,
      mode,
      signal: abortCtl.signal,
      emit,
      pageInfo: () => {
        const wc = activeWC();
        return { url: wc?.getURL() ?? '', title: wc?.getTitle() ?? '' };
      },
      runTool,
    });
  } catch (err) {
    if (err.name === 'AbortError') emit({ type: 'tool', text: 'Stopped.' });
    else emit({ type: 'error', text: String(err.message || err) });
  } finally {
    abortCtl = null;
    emit({ type: 'done' });
  }
}

/* --------------------------------- IPC --------------------------------- */

function registerIpc() {
  ipcMain.handle('tabs:new', (_e, url) => createTab(url));
  ipcMain.handle('tabs:newPrivate', () => createTab(HOME, { priv: true }));
  ipcMain.handle('tabs:activate', (_e, id) => activate(id));
  ipcMain.handle('tabs:close', (_e, id) => closeTab(id));
  ipcMain.handle('nav:go', (_e, url) => activeWC()?.loadURL(normalizeUrl(url)));
  ipcMain.handle('nav:back', () => activeWC()?.navigationHistory.goBack());
  ipcMain.handle('nav:forward', () => activeWC()?.navigationHistory.goForward());
  ipcMain.handle('nav:reload', () => activeWC()?.reload());
  ipcMain.handle('panel:toggle', () => setPanel(!panelOpen));
  ipcMain.handle('panel:set', (_e, open) => setPanel(!!open));
  ipcMain.handle('menu:more', () => showMoreMenu());
  ipcMain.handle('menu:extensions', () => showExtensionsMenu());

  ipcMain.handle('settings:get', () => {
    const s = loadSettings();
    return {
      model: s.model,
      autoApprove: !!s.autoApprove,
      hasKey: !!getApiKey(),
      keyFromEnv: !!process.env.ANTHROPIC_API_KEY,
      keyEncrypted: safeStorage.isEncryptionAvailable(),
    };
  });
  ipcMain.handle('settings:set', (_e, { model, autoApprove, apiKey, clearKey }) => {
    const s = loadSettings();
    s.model = String(model || DEFAULT_MODEL).trim();
    s.autoApprove = !!autoApprove;
    saveSettings(s);
    if (clearKey) setApiKey('');
    else if (apiKey) setApiKey(String(apiKey).trim());
    return true;
  });

  ipcMain.handle('agent:run', (_e, payload) => {
    if (abortCtl) return; // already running
    handleAgentRun(payload);
  });
  ipcMain.handle('agent:stop', () => abortCtl?.abort());
  ipcMain.handle('agent:reset', () => {
    abortCtl?.abort();
    chat = [];
  });
}

/* -------------------------------- window -------------------------------- */

function buildMenu() {
  const t = (label, accelerator, click) => ({ label, accelerator, click });
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'File',
        submenu: [
          t('New Tab', 'CmdOrCtrl+T', () => createTab(HOME)),
          t('New Private Tab', 'CmdOrCtrl+Shift+N', () => createTab(HOME, { priv: true })),
          t('Close Tab', 'CmdOrCtrl+W', () => closeTab(activeId)),
          t('Focus Address Bar', 'CmdOrCtrl+L', () => win.webContents.send('focus-address')),
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      {
        label: 'View',
        submenu: [
          t('Toggle AI Tools Panel', 'CmdOrCtrl+Shift+K', () => setPanel(!panelOpen)),
          t('Reload', 'CmdOrCtrl+R', () => activeWC()?.reload()),
          t('Page Developer Tools', 'CmdOrCtrl+Alt+I', () => activeWC()?.openDevTools({ mode: 'detach' })),
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
        ],
      },
      { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    ])
  );
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 900,
    minHeight: 560,
    title: 'Aethelsoft',
    backgroundColor: '#14161a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('resize', layoutViews);
  // The browser UI itself must never navigate or open windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.once('did-finish-load', () => {
    createTab(HOME);
    win.webContents.send('panel', { open: panelOpen });
  });
}

function aethelsoftHandler(request) {
  const name = new URL(request.url).hostname || 'home';
  const { status, html } = renderPage(name, {
    bookmarks: loadBookmarks(),
    history: loadVisits().slice(0, 300),
    apps: APPS.map((a) => ({ ...a, icon: appIcons[a.id] || '' })),
    version: app.getVersion(),
    accountServer: process.env.AETHELSOFT_ACCOUNT_URL || '',
    domains: (process.env.AETHELSOFT_DOMAINS || 'aethelsoft.com,redway.com').split(',').map((s) => s.trim()).filter(Boolean),
  });
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

app.setName('Aethelsoft'); // also names the settings folder in the OS user-data directory

app.whenReady().then(() => {
  // Deny camera, mic, location, notifications etc. by default, in normal and private tabs.
  const deny = (_wc, permission, cb) => cb(['fullscreen', 'clipboard-sanitized-write'].includes(permission));
  const priv = session.fromPartition(PRIVATE_PARTITION);
  session.defaultSession.setPermissionRequestHandler(deny);
  priv.setPermissionRequestHandler(deny);
  // Each session needs its own handler for the aethelsoft:// scheme.
  session.defaultSession.protocol.handle('aethelsoft', aethelsoftHandler);
  priv.protocol.handle('aethelsoft', aethelsoftHandler);

  registerIpc();
  buildMenu();
  appIcons = readJson('app-icons.json', {});
  createWindow();
  fetchAppIcons(); // background
  loadSavedExtensions(); // background
});

app.on('before-quit', flushVisits);
app.on('window-all-closed', () => app.quit());
