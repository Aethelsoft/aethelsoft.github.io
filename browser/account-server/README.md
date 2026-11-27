# Aethelsoft account server

Creates real mailboxes like `you@aethelsoft.com` and `you@redway.com` as Google Workspace users. It has no dependencies (Node 18+). The Aethelsoft browser's `aethelsoft://signup` page posts to it.

Run this on a server, not inside the browser: it holds credentials that can create users in your Workspace.

## What you need first

1. **The domains.** You must own `aethelsoft.com` and `redway.com` (or whichever you choose).
2. **A Google Workspace account.** Add the extra domains as secondary domains and verify them (Admin console > Account > Domains > Manage domains). Set the MX records Google gives you.
3. **Budget.** Each user you create is a paid Workspace seat. Check Admin console > Billing that automatic licensing is on, otherwise new users won't have Gmail until a license is assigned. Set `SIGNUP_CODE` so only people you invite can sign up.

Menu names in Google's consoles change now and then, so follow the current docs if a label differs.

## Google setup (one time)

1. In Google Cloud Console, create a project and enable the **Admin SDK API**.
2. Create a **service account** and download a JSON key. Keep it out of git and out of the browser app.
3. In the Admin console, go to Security > Access and data control > API controls > **Domain-wide delegation**, add the service account's Client ID, and grant exactly this scope:
   `https://www.googleapis.com/auth/admin.directory.user`
4. Create a dedicated admin user (for example `signup-admin@aethelsoft.com`) with only the *User management* privilege, not a super admin. The server acts as this user.

## Run it

```bash
cd account-server
export ALLOWED_DOMAINS=aethelsoft.com,redway.com
export GOOGLE_KEY_FILE=/secure/path/service-account.json
export GOOGLE_ADMIN_EMAIL=signup-admin@aethelsoft.com
export SIGNUP_CODE=choose-a-long-random-code
node server.js
```

Put it behind HTTPS (Caddy, nginx or Cloudflare). People see a temporary password on the result page, so plain HTTP is not acceptable in production.

Then start the browser pointing at it:

```bash
AETHELSOFT_ACCOUNT_URL=https://accounts.aethelsoft.com npm start
```

and open `aethelsoft://signup`.

## Try it without Google

```bash
MOCK=1 ALLOWED_DOMAINS=aethelsoft.com,redway.com node server.js
AETHELSOFT_ACCOUNT_URL=http://localhost:8787 npm start
```

Mock mode keeps users in memory, so nothing real is created.

## How it protects you

- Optional invite code (`SIGNUP_CODE`), compared in constant time
- Per-IP attempt limit (`MAX_ATTEMPTS_PER_IP_PER_HOUR`)
- Username rules, a reserved-name list, and a domain allowlist
- A random temporary password per user, shown once and forced to change at first sign-in; passwords are never logged
- Recovery email required, and it can't be one of your own domains

## Limits

- It creates accounts only. It doesn't delete users, reset passwords or manage licenses; use the Admin console for those.
- Self-service sign-up on a paid service can be abused. For a public launch, add email verification or manual approval first.
