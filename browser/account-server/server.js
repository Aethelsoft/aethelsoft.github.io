// Aethelsoft account server: lets people create their own address
// (e.g. you@aethelsoft.com, you@redway.com) as a Google Workspace user.
//
// Runs separately from the browser, because it holds the Google credentials.
// Never ship the service-account key inside the browser app.

const http = require('http');
const crypto = require('crypto');
const { createDirectory } = require('./google');

const PORT = Number(process.env.PORT || 8787);
const DOMAINS = (process.env.ALLOWED_DOMAINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const INVITE = process.env.SIGNUP_CODE || '';
const MAX_ATTEMPTS = Number(process.env.MAX_ATTEMPTS_PER_IP_PER_HOUR || 10);
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const MOCK = process.env.MOCK === '1';

if (!DOMAINS.length) {
  console.error('Set ALLOWED_DOMAINS, for example: ALLOWED_DOMAINS=aethelsoft.com,redway.com');
  process.exit(1);
}
if (!MOCK && (!process.env.GOOGLE_KEY_FILE || !process.env.GOOGLE_ADMIN_EMAIL)) {
  console.error('Set GOOGLE_KEY_FILE and GOOGLE_ADMIN_EMAIL (or MOCK=1 to test without Google).');
  process.exit(1);
}
if (!INVITE) {
  console.warn('WARNING: SIGNUP_CODE is not set. Anyone who can reach this server can create a Workspace user, and each user is a paid seat.');
}

const directory = createDirectory({
  mock: MOCK,
  keyFile: process.env.GOOGLE_KEY_FILE,
  adminEmail: process.env.GOOGLE_ADMIN_EMAIL,
});

const RESERVED = new Set([
  'admin', 'administrator', 'postmaster', 'abuse', 'support', 'root', 'webmaster', 'hostmaster',
  'security', 'info', 'noreply', 'no-reply', 'mail', 'help', 'contact', 'billing', 'aethelsoft', 'redway',
]);

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/;
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ------------------------------- helpers ------------------------------- */

const attempts = new Map(); // ip -> [timestamps]
function allowAttempt(ip) {
  const now = Date.now();
  const recent = (attempts.get(ip) || []).filter((t) => now - t < 3_600_000);
  recent.push(now);
  attempts.set(ip, recent);
  return recent.length <= MAX_ATTEMPTS;
}

function clientIp(req) {
  if (TRUST_PROXY) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return req.socket.remoteAddress || 'unknown';
}

function sameSecret(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function readBody(req, limit = 10_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const STYLE = `body{margin:0;min-height:100vh;display:flex;justify-content:center;background:#14161a;color:#e8eaed;font:15px/1.5 system-ui,sans-serif}
main{max-width:520px;width:100%;padding:12vh 20px}h1{font:700 34px Georgia,serif;color:#d97757;margin:0 0 12px}
code{display:block;margin:6px 0 16px;padding:10px 12px;background:#1d2026;border:1px solid #2f343e;border-radius:8px;font-size:17px;word-break:break-all}
a{color:#d97757}p{color:#c3c7cf}.muted{color:#9aa0ab;font-size:13px}`;

function html(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${esc(title)}</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`;
}

function send(res, status, body, type = 'text/html; charset=utf-8') {
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  res.end(body);
}

const problem = (res, status, message) =>
  send(res, status, html('Could not create address', `<h1>Aethelsoft</h1><p>${esc(message)}</p><p class="muted">Use your browser's back button to fix it and try again.</p>`));

/* ------------------------------- sign-up ------------------------------- */

async function signup(req, res) {
  if (!allowAttempt(clientIp(req))) return problem(res, 429, 'Too many attempts from your network. Please try again later.');

  let form;
  try {
    form = Object.fromEntries(new URLSearchParams(await readBody(req)));
  } catch {
    return problem(res, 413, 'That request was too large.');
  }

  const username = String(form.username || '').trim().toLowerCase();
  const domain = String(form.domain || '').trim().toLowerCase();
  const first = String(form.first_name || '').replace(/[<>]/g, '').trim().slice(0, 40);
  const last = String(form.last_name || '').replace(/[<>]/g, '').trim().slice(0, 40);
  const recovery = String(form.recovery_email || '').trim();

  if (INVITE && !sameSecret(form.invite_code || '', INVITE)) return problem(res, 403, 'That invite code is not valid.');
  if (!DOMAINS.includes(domain)) return problem(res, 400, 'Please choose one of the available domains.');
  if (!USERNAME_RE.test(username) || username.includes('..')) {
    return problem(res, 400, 'Use 3 to 30 characters: lowercase letters, numbers, dots, dashes or underscores. Start and end with a letter or number.');
  }
  if (RESERVED.has(username)) return problem(res, 400, 'That name is reserved. Please pick another.');
  if (!first || !last) return problem(res, 400, 'Please enter your first and last name.');
  if (!EMAIL_RE.test(recovery) || DOMAINS.includes(recovery.split('@')[1].toLowerCase())) {
    return problem(res, 400, 'Enter a valid recovery email that is not one of our own addresses.');
  }

  const email = `${username}@${domain}`;
  const tempPassword = crypto.randomBytes(15).toString('base64url');

  try {
    if (await directory.exists(email)) return problem(res, 409, `${email} is already taken. Please pick another name.`);
    await directory.create({
      primaryEmail: email,
      name: { givenName: first, familyName: last },
      password: tempPassword,
      changePasswordAtNextLogin: true,
      recoveryEmail: recovery,
    });
  } catch (err) {
    if (err.status === 409) return problem(res, 409, `${email} is already taken. Please pick another name.`);
    console.error('create failed:', err.message); // never log the password
    return problem(res, 502, 'We could not create your address right now. Please try again later.');
  }

  console.log(`created ${email}`);
  return send(
    res,
    200,
    html(
      'Your address is ready',
      `<h1>Welcome to Aethelsoft</h1>
<p>Your new address:</p><code>${esc(email)}</code>
<p>Temporary password (shown once, copy it now):</p><code>${esc(tempPassword)}</code>
<p>Sign in at <a href="https://mail.google.com">mail.google.com</a>. You will be asked to choose a new password the first time.</p>
<p class="muted">If you lose this page, use your recovery email to reset the password.</p>`
    )
  );
}

/* -------------------------------- server -------------------------------- */

const server = http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && pathname === '/health') return send(res, 200, 'ok', 'text/plain');
    if (req.method === 'POST' && pathname === '/signup') return await signup(req, res);
    return send(res, 404, html('Not found', '<h1>Aethelsoft</h1><p>Nothing here.</p>'));
  } catch (err) {
    console.error('unexpected error:', err.message);
    return send(res, 500, html('Error', '<h1>Aethelsoft</h1><p>Something went wrong. Please try again later.</p>'));
  }
});

server.listen(PORT, () => {
  console.log(`Aethelsoft account server on :${PORT} for ${DOMAINS.join(', ')}${MOCK ? ' (MOCK mode, no Google)' : ''}`);
});
