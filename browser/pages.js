// Built-in pages served at aethelsoft://<name>  (home, bookmarks, about).
// They are plain generated HTML: no scripts, and a strict CSP.

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const safeLink = (url) => (/^https?:\/\//i.test(url) ? esc(url) : '#');

const STYLE = `
:root{--bg:#f1efe9;--card:#faf8f4;--line:#d9d4c9;--text:#2a2420;--muted:#7d756b;--accent:#8a6a3f}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;display:flex;flex-direction:column;align-items:center}
main{width:100%;max-width:640px;padding:12vh 20px 40px;text-align:center}
h1{margin:0;font:700 56px/1.1 Georgia,"Times New Roman",serif;letter-spacing:.5px;color:var(--accent)}
.tag{margin:6px 0 28px;color:var(--muted)}
form{display:flex}
input[type=search]{flex:1;height:46px;padding:0 20px;font:inherit;color:var(--text);background:var(--card);border:1px solid var(--line);border-radius:23px;outline:none}
input[type=search]:focus{border-color:var(--accent)}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin-top:32px}
.tile{display:block;padding:14px 10px;color:var(--text);text-decoration:none;background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tile:hover{border-color:var(--accent)}
footer{margin-top:40px;color:var(--muted);font-size:13px}
footer a,.list a{color:var(--accent);text-decoration:none}
footer a:hover,.list a:hover{text-decoration:underline}
.list{text-align:left;margin-top:24px;display:flex;flex-direction:column;gap:6px}
.list a{display:block;padding:10px 14px;background:var(--card);border:1px solid var(--line);border-radius:10px}
.list small{display:block;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
table{width:100%;margin-top:24px;border-collapse:collapse;text-align:left}
td{padding:8px 0;border-bottom:1px solid var(--line)}td:first-child{color:var(--muted);width:40%}
form.stack{flex-direction:column;gap:14px;text-align:left;margin-top:24px}
label{display:flex;flex-direction:column;gap:4px;color:var(--muted);font-size:13px}
input[type=text],input[type=email],select{height:40px;padding:0 12px;font:inherit;color:var(--text);background:var(--card);border:1px solid var(--line);border-radius:8px;outline:none}
input[type=text]:focus,input[type=email]:focus,select:focus{border-color:var(--accent)}
.addr{display:flex;align-items:center;gap:8px}.addr input{flex:1;min-width:0}
.btn{height:44px;font:inherit;font-weight:600;color:#fff;background:var(--accent);border:0;border-radius:8px;cursor:pointer}
main.home{max-width:760px;padding:6vh 20px 32px}
.card{margin:26px 0;padding:28px 20px;background:var(--card);border:1px solid var(--line);border-radius:20px}
.card .tag{margin:12px 0 0}
.apps{padding:18px;background:var(--card);border:1px solid var(--line);border-radius:20px}
.apps h2{margin:0 0 12px;font:600 12px system-ui,sans-serif;color:var(--muted);text-align:left;letter-spacing:.06em;text-transform:uppercase}
.app-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(80px,1fr));gap:8px}
.app{display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 6px;color:var(--text);text-decoration:none;border-radius:12px}
.app:hover{background:var(--bg)}
.app .ic{width:44px;height:44px;display:flex;align-items:center;justify-content:center;border-radius:12px;background:var(--bg);border:1px solid var(--line);font-weight:700;font-size:18px;color:var(--accent)}
.app .ic img{width:26px;height:26px;object-fit:contain}
.app .nm{font-size:12px;color:var(--muted)}
.day{margin:18px 0 4px;text-align:left;font-size:12px;font-weight:600;color:var(--muted)}
`;

function layout(title, body, formExtra = '') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action https://duckduckgo.com ${esc(formExtra)}">
<title>${esc(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`;
}

const footer = `<footer><a href="aethelsoft://home">Home</a> &middot; <a href="aethelsoft://bookmarks">Bookmarks</a> &middot; <a href="aethelsoft://history">History</a> &middot; <a href="aethelsoft://signup">Get an address</a> &middot; <a href="aethelsoft://about">About</a></footer>`;

// Home: search bar, then the title card, then the apps box (top to bottom).
function home({ apps = [] }) {
  const tiles = apps
    .map((a) => {
      const icon = a.icon && String(a.icon).startsWith('data:image/') ? `<img alt="" src="${esc(a.icon)}">` : esc(a.letter || a.name[0]);
      return `<a class="app" href="${safeLink(a.url)}" target="_blank" rel="noopener"><span class="ic">${icon}</span><span class="nm">${esc(a.name)}</span></a>`;
    })
    .join('');
  return layout(
    'Aethelsoft',
    `<main class="home">
  <form action="https://duckduckgo.com/" method="get">
    <input type="search" name="q" placeholder="Search the web" autofocus autocomplete="off">
  </form>
  <section class="card">
    <h1>Aethelsoft</h1>
    <p class="tag">Browse the web, with Aethelsoft AI beside you.</p>
  </section>
  <section class="apps">
    <h2>Apps</h2>
    <div class="app-grid">${tiles}</div>
  </section>
  ${footer}
</main>`
  );
}

function historyPage({ history = [] }) {
  if (!history.length) {
    return layout('History', `<main><h1 style="font-size:40px">History</h1><p class="tag">Pages you visit will appear here.</p>${footer}</main>`);
  }
  let last = '';
  const rows = [];
  for (const v of history) {
    const day = new Date(v.time).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    if (day !== last) {
      rows.push(`<div class="day">${esc(day)}</div>`);
      last = day;
    }
    rows.push(`<a href="${safeLink(v.url)}">${esc(v.title || v.url)}<small>${esc(v.url)}</small></a>`);
  }
  return layout('History', `<main><h1 style="font-size:40px">History</h1><div class="list">${rows.join('')}</div>${footer}</main>`);
}

function bookmarksPage({ bookmarks }) {
  const items = bookmarks.length
    ? bookmarks
        .map((b) => `<a href="${safeLink(b.url)}">${esc(b.title || b.url)}<small>${esc(b.url)}</small></a>`)
        .join('')
    : '<p style="color:var(--muted)">No bookmarks yet. Open the ⋯ menu on any page and choose "Bookmark this page".</p>';
  return layout('Bookmarks', `<main><h1 style="font-size:40px">Bookmarks</h1><div class="list">${items}</div>${footer}</main>`);
}

function about({ version }) {
  const rows = [
    ['Aethelsoft', esc(version)],
    ['Chromium', esc(process.versions.chrome)],
    ['Electron', esc(process.versions.electron)],
    ['Node.js', esc(process.versions.node)],
  ]
    .map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`)
    .join('');
  return layout('About Aethelsoft', `<main><h1 style="font-size:40px">About Aethelsoft</h1><table>${rows}</table>${footer}</main>`);
}

function signup({ accountServer, domains }) {
  let origin = '';
  try {
    const u = new URL(accountServer);
    if (u.protocol === 'https:' || u.hostname === 'localhost') origin = u.origin;
  } catch {
    /* not configured */
  }
  const title = '<h1 style="font-size:40px">Get an address</h1>';
  if (!origin) {
    return layout(
      'Get an address',
      `<main>${title}<p class="tag">Sign-up isn't set up yet. Start Aethelsoft with AETHELSOFT_ACCOUNT_URL set to your account server's https address.</p>${footer}</main>`
    );
  }
  const options = domains.map((d) => `<option>${esc(d)}</option>`).join('');
  return layout(
    'Get an address',
    `<main>${title}
  <p class="tag">Create your own Aethelsoft email address.</p>
  <form class="stack" action="${esc(origin)}/signup" method="post">
    <div class="addr">
      <input type="text" name="username" placeholder="yourname" required minlength="3" maxlength="30" pattern="[a-z0-9][a-z0-9._\\-]{1,28}[a-z0-9]" autocomplete="off">
      <span>@</span>
      <select name="domain">${options}</select>
    </div>
    <label>First name<input type="text" name="first_name" required maxlength="40"></label>
    <label>Last name<input type="text" name="last_name" required maxlength="40"></label>
    <label>Your current email (used for account recovery)<input type="email" name="recovery_email" required></label>
    <label>Invite code (if you have one)<input type="text" name="invite_code" autocomplete="off"></label>
    <button class="btn" type="submit">Create my address</button>
  </form>${footer}</main>`,
    origin
  );
}

const PAGES = { home, bookmarks: bookmarksPage, history: historyPage, signup, about };

// Returns { status, html } for an aethelsoft://<name> address.
function renderPage(name, ctx) {
  const fn = PAGES[String(name).toLowerCase()];
  if (fn) return { status: 200, html: fn(ctx) };
  return {
    status: 404,
    html: layout(
      'Page not found',
      `<main><h1 style="font-size:40px">Not found</h1><p class="tag">There is no page at aethelsoft://${esc(name)}</p>${footer}</main>`
    ),
  };
}

module.exports = { renderPage };
