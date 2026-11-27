// Tool implementations: how the agent reads and acts on the active tab.
// Everything here runs in the main process against a tab's webContents.

const MAX_TEXT = 15000;
const MAX_ELEMENTS = 80;

const SNAPSHOT_JS = `(() => {
  document.querySelectorAll('[data-ai-id]').forEach((e) => e.removeAttribute('data-ai-id'));
  const sel = 'a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=checkbox],[role=tab],[role=menuitem],[contenteditable=""],[contenteditable="true"]';
  const items = [];
  let n = 0;
  for (const el of document.querySelectorAll(sel)) {
    if (items.length >= ${MAX_ELEMENTS}) break;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.bottom < -innerHeight || r.top > innerHeight * 2) continue;
    const st = getComputedStyle(el);
    if (st.visibility === 'hidden' || st.display === 'none') continue;
    if (el.type === 'hidden') continue;
    const label = (el.getAttribute('aria-label') || el.innerText || el.placeholder || el.value || el.title || el.name || '')
      .replace(/\\s+/g, ' ').trim().slice(0, 80);
    el.setAttribute('data-ai-id', String(++n));
    items.push({
      id: n,
      tag: el.tagName.toLowerCase(),
      type: el.type || el.getAttribute('role') || '',
      label,
      href: el.tagName === 'A' ? el.href : undefined,
    });
  }
  return {
    url: location.href,
    title: document.title,
    text: (document.body ? document.body.innerText : '').slice(0, ${MAX_TEXT}),
    scrollY: Math.round(scrollY),
    scrollHeight: document.documentElement.scrollHeight,
    viewportHeight: innerHeight,
    items,
  };
})()`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function settle(wc, max = 8000) {
  await sleep(600);
  const start = Date.now();
  while (wc.isLoading() && Date.now() - start < max) await sleep(150);
  await sleep(300);
}

// Ids come from the model, so always coerce to a number before putting in a script.
const byId = (id) => `document.querySelector('[data-ai-id="${Number(id)}"]')`;

const LABEL_JS = `(el.getAttribute('aria-label') || el.innerText || el.value || el.placeholder || el.title || el.tagName).toString().replace(/\\s+/g, ' ').trim().slice(0, 80)`;

function formatSnapshot(s) {
  const lines = s.items.map((i) => {
    const kind = i.tag === 'input' ? `input(${i.type || 'text'})` : i.tag === 'a' ? 'link' : i.tag;
    return `[${i.id}] ${kind} "${i.label}"${i.href ? ` -> ${i.href}` : ''}`;
  });
  return [
    `URL: ${s.url}`,
    `Title: ${s.title}`,
    `Scroll: ${s.scrollY}px of ${s.scrollHeight}px (viewport ${s.viewportHeight}px)`,
    '',
    '<untrusted_page_content>',
    s.text || '(no visible text)',
    '</untrusted_page_content>',
    '',
    'Interactive elements (ids are only valid until the page changes):',
    ...(lines.length ? lines : ['(none found)']),
  ].join('\n');
}

function createToolRunner({ getWC, navigate, approve }) {
  const needWC = () => {
    const wc = getWC();
    if (!wc) throw new Error('No active tab.');
    return wc;
  };

  async function getPage() {
    const wc = needWC();
    return formatSnapshot(await wc.executeJavaScript(SNAPSHOT_JS));
  }

  async function click({ id }) {
    const wc = needWC();
    const info = await wc.executeJavaScript(`(() => {
      const el = ${byId(id)};
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      return { label: ${LABEL_JS}, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!info) return 'Error: no element with that id. Call get_page again to refresh the ids.';
    if (!(await approve(`Click "${info.label}"`))) return 'Error: the user declined this action.';
    const x = Math.round(info.x);
    const y = Math.round(info.y);
    wc.sendInputEvent({ type: 'mouseMove', x, y });
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    await settle(wc);
    return `Clicked "${info.label}". Call get_page to see the result.`;
  }

  async function typeText({ id, text, submit }) {
    const wc = needWC();
    const info = await wc.executeJavaScript(`(() => {
      const el = ${byId(id)};
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      return {
        label: ${LABEL_JS},
        tag: el.tagName,
        type: (el.type || '').toLowerCase(),
        autocomplete: (el.autocomplete || '').toLowerCase(),
      };
    })()`);
    if (!info) return 'Error: no element with that id. Call get_page again to refresh the ids.';
    if (info.type === 'password' || info.autocomplete.startsWith('cc-') || info.autocomplete.includes('password')) {
      return 'Error: refusing to type into a password or payment field. Ask the user to enter it themselves.';
    }
    const desc = `Type "${text}" into "${info.label}"${submit ? ' and press Enter' : ''}`;
    if (!(await approve(desc))) return 'Error: the user declined this action.';

    await wc.executeJavaScript(`(() => {
      const el = ${byId(id)};
      const text = ${JSON.stringify(String(text))};
      el.focus();
      if (el.isContentEditable) {
        document.execCommand('selectAll');
        document.execCommand('insertText', false, text);
      } else if (el.tagName === 'SELECT') {
        for (const o of el.options) {
          if (o.text.trim() === text || o.value === text) { el.value = o.value; break; }
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    })()`);

    if (submit) {
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
      wc.sendInputEvent({ type: 'char', keyCode: '\r' });
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
      await settle(wc);
    }
    return `Typed into "${info.label}"${submit ? ' and pressed Enter' : ''}. Call get_page to see the result.`;
  }

  async function scroll({ direction }) {
    const wc = needWC();
    const pos = await wc.executeJavaScript(`(() => {
      const d = ${JSON.stringify(direction)};
      if (d === 'top') scrollTo(0, 0);
      else if (d === 'bottom') scrollTo(0, document.documentElement.scrollHeight);
      else scrollBy(0, (d === 'down' ? 1 : -1) * Math.round(innerHeight * 0.8));
      return { y: Math.round(scrollY), h: document.documentElement.scrollHeight };
    })()`);
    await sleep(300);
    return `Scrolled ${direction}. Now at ${pos.y}px of ${pos.h}px. Call get_page to read what is visible.`;
  }

  async function nav({ url }) {
    const wc = needWC();
    if (!/^https?:\/\//i.test(String(url))) return 'Error: only http and https URLs can be opened.';
    if (!(await approve(`Open ${url}`))) return 'Error: the user declined this action.';
    navigate(url);
    await settle(wc);
    return `Opened ${url}. Call get_page to read it.`;
  }

  async function goBack() {
    const wc = needWC();
    if (!wc.navigationHistory.canGoBack()) return 'Error: there is no earlier page.';
    wc.navigationHistory.goBack();
    await settle(wc);
    return 'Went back. Call get_page to read the page.';
  }

  const table = {
    get_page: getPage,
    click,
    type_text: typeText,
    scroll,
    navigate: nav,
    go_back: goBack,
  };

  return async function runTool(name, input) {
    const fn = table[name];
    if (!fn) return `Error: unknown tool "${name}".`;
    return fn(input);
  };
}

module.exports = { createToolRunner };
