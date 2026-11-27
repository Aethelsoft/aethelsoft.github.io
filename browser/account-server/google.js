// Minimal Google Workspace Directory API client. No dependencies.
//
// Auth: a service account with domain-wide delegation, acting as a Workspace
// admin (the "subject"). We sign a JWT, exchange it for an access token, then
// call the Admin SDK Directory API.

const crypto = require('crypto');
const fs = require('fs');

const SCOPE = 'https://www.googleapis.com/auth/admin.directory.user';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://admin.googleapis.com/admin/directory/v1';

const b64url = (s) => Buffer.from(s).toString('base64url');

function fail(message, status) {
  return Object.assign(new Error(message), { status });
}

function createDirectory({ mock, keyFile, adminEmail }) {
  // Mock mode: an in-memory directory so the flow can be tested without Google.
  if (mock) {
    const users = new Set();
    return {
      exists: async (email) => users.has(email),
      create: async (u) => {
        if (users.has(u.primaryEmail)) throw fail('Entity already exists.', 409);
        users.add(u.primaryEmail);
      },
    };
  }

  const key = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
  let token = null;
  let expiresAt = 0;

  async function getToken() {
    if (token && Date.now() < expiresAt - 60_000) return token;
    const now = Math.floor(Date.now() / 1000);
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = b64url(
      JSON.stringify({ iss: key.client_email, sub: adminEmail, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })
    );
    const signature = crypto.createSign('RSA-SHA256').update(`${header}.${claims}`).sign(key.private_key).toString('base64url');
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${header}.${claims}.${signature}`,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw fail(`Google auth failed: ${data.error_description || data.error || res.status}`, res.status);
    token = data.access_token;
    expiresAt = Date.now() + data.expires_in * 1000;
    return token;
  }

  async function call(path, init = {}) {
    const res = await fetch(API + path, {
      ...init,
      headers: { authorization: `Bearer ${await getToken()}`, 'content-type': 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  }

  return {
    async exists(email) {
      const { res, data } = await call(`/users/${encodeURIComponent(email)}?fields=id`);
      if (res.ok) return true;
      if (res.status === 404) return false;
      throw fail(data.error?.message || `Directory lookup failed (${res.status})`, res.status);
    },
    async create(user) {
      const { res, data } = await call('/users', { method: 'POST', body: JSON.stringify(user) });
      if (!res.ok) throw fail(data.error?.message || `Directory create failed (${res.status})`, res.status);
    },
  };
}

module.exports = { createDirectory };
