import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { parse } from 'csv-parse/sync';
import * as oidc from 'openid-client';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const authMode = process.env.AUTH_MODE || 'local';
const port = Number(process.env.PORT || 3000);
const appOrigin = new URL(process.env.APP_ORIGIN || `http://localhost:${port}`);
const callbackUrl = process.env.OIDC_REDIRECT_URI || new URL('/auth/callback', appOrigin).href;
const adminEmail = (process.env.ADMIN_EMAIL || 'allan@moyeecoffee.com').trim().toLowerCase();
const sessionCookie = 'moyee_wrapped_session';
const stateCookie = 'moyee_wrapped_state';
const sessionLifetime = 8 * 60 * 60;
const sessionKey = process.env.SESSION_SECRET
  ? createHash('sha256').update(process.env.SESSION_SECRET).digest()
  : null;
let oidcConfig = null;
let memberRecords = [];

if (!['local', 'shopify'].includes(authMode)) {
  throw new Error('AUTH_MODE must be "local" or "shopify".');
}

if (appOrigin.pathname !== '/' || appOrigin.search || appOrigin.hash) {
  throw new Error('APP_ORIGIN must be an origin without a path, query, or fragment.');
}

if (authMode === 'shopify') {
  const issuer = process.env.SHOPIFY_ACCOUNT_ISSUER;
  const clientId = process.env.SHOPIFY_ACCOUNT_CLIENT_ID;
  const csvSetting = process.env.MEMBER_CSV_PATH || 'member_wrapped_PRIVATE.csv';
  const csvPath = isAbsolute(csvSetting) ? csvSetting : resolve(root, csvSetting);

  if (!issuer || !clientId || !sessionKey) {
    throw new Error('Shopify mode requires SHOPIFY_ACCOUNT_ISSUER, SHOPIFY_ACCOUNT_CLIENT_ID, and SESSION_SECRET.');
  }
  if (process.env.NODE_ENV === 'production' && appOrigin.protocol !== 'https:') {
    throw new Error('APP_ORIGIN must use HTTPS in production.');
  }
  const callback = new URL(callbackUrl);
  if (callback.origin !== appOrigin.origin || callback.pathname !== '/auth/callback' || callback.search || callback.hash) {
    throw new Error('OIDC_REDIRECT_URI must use the same origin and /auth/callback path as the app.');
  }
  if (process.env.NODE_ENV === 'production' && callback.protocol !== 'https:') {
    throw new Error('OIDC_REDIRECT_URI must use HTTPS in production.');
  }
  if (process.env.SESSION_SECRET.length < 32) {
    throw new Error('SESSION_SECRET must contain at least 32 characters.');
  }

  const csvText = await readFile(csvPath, 'utf8');
  memberRecords = parse(csvText, {
    bom: true,
    columns: headers => headers.map(header => header.trim()),
    skip_empty_lines: true,
    trim: true
  });
  const requiredHeaders = ['name', 'email', 'explicit_total_grams', 'explicit_total_bags', 'standalone_product_breakdown'];
  const csvHeaders = new Set(Object.keys(memberRecords[0] || {}));
  if (!requiredHeaders.every(header => csvHeaders.has(header)) || !memberRecords.length) {
    throw new Error('The configured member CSV is empty or missing required columns.');
  }

  const seenEmails = new Set();
  for (const [index, record] of memberRecords.entries()) {
    const email = normalizeEmail(record.email);
    if (!email || seenEmails.has(email)) {
      throw new Error(`The configured member CSV has a missing or duplicate email at row ${index + 2}.`);
    }
    seenEmails.add(email);
  }

  const issuerUrl = new URL(issuer);
  const localIssuer = process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(issuerUrl.hostname);
  if (issuerUrl.protocol !== 'https:' && !localIssuer) {
    throw new Error('SHOPIFY_ACCOUNT_ISSUER must use HTTPS except for local development.');
  }
  const clientSecret = process.env.SHOPIFY_ACCOUNT_CLIENT_SECRET;
  oidcConfig = await oidc.discovery(
    new URL(issuer),
    clientId,
    clientSecret ? { client_secret: clientSecret } : undefined
  );
}

const memberFields = [
  'name',
  'email',
  'explicit_total_grams',
  'explicit_total_bags',
  'orders',
  'distinct_standalone_coffees',
  'distinct_standalone_microlots',
  'standalone_product_breakdown',
  'home_machine_breakdown',
  'draft_personality'
];

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function publicMember(record) {
  return Object.fromEntries(memberFields.map(field => [field, record[field] || '']));
}

function cookieValue(request, name) {
  const item = (request.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith(`${name}=`));
  return item ? item.slice(name.length + 1) : '';
}

function setCookie(response, name, value, maxAge, path = '/') {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  response.append('Set-Cookie', `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`);
}

function seal(payload) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', sessionKey, iv);
  const encryptedPayload = Buffer.from(JSON.stringify(payload));
  const encrypted = Buffer.concat([cipher.update(encryptedPayload), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

function unseal(value) {
  if (!sessionKey || !value) return null;
  try {
    const packed = Buffer.from(value, 'base64url');
    if (packed.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', sessionKey, packed.subarray(0, 12));
    decipher.setAuthTag(packed.subarray(12, 28));
    const decrypted = Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]);
    return JSON.parse(decrypted.toString('utf8'));
  } catch {
    return null;
  }
}

function openSession(value) {
  const session = unseal(value);
  if (!session || typeof session.email !== 'string' || typeof session.expiresAt !== 'number' || session.expiresAt <= Date.now()) return null;
  return { email: normalizeEmail(session.email) };
}

function requireSession(request, response, next) {
  request.memberSession = openSession(cookieValue(request, sessionCookie));
  if (!request.memberSession) {
    response.status(401).json({ error: 'Shopify sign-in is required.' });
    return;
  }
  next();
}

function requireAdmin(request, response, next) {
  if (request.memberSession.email !== adminEmail) {
    response.status(403).json({ error: 'Admin access is required.' });
    return;
  }
  next();
}

function clearStateCookie(response) {
  setCookie(response, stateCookie, '', 0, '/auth/callback');
}

const app = express();
const appHtml = await readFile(resolve(root, 'index.html'), 'utf8');
app.disable('x-powered-by');
app.use('/api', (request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});
app.get('/healthz', (request, response) => response.json({ ok: true, authMode }));
app.get('/', (request, response) => {
  const modeScript = `<script>window.MOYEE_AUTH_MODE=${JSON.stringify(authMode)};</script>`;
  response.type('html').send(appHtml.replace('</head>', `${modeScript}</head>`));
});
app.use('/images', express.static(resolve(root, 'images'), { dotfiles: 'deny', fallthrough: false, index: false }));

app.get('/auth/login', async (request, response) => {
  if (authMode !== 'shopify' || !oidcConfig) {
    response.status(503).send('Shopify sign-in is not configured.');
    return;
  }
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const verifier = oidc.randomPKCECodeVerifier();
  const challenge = await oidc.calculatePKCECodeChallenge(verifier);
  const transaction = seal({ state, nonce, verifier, expiresAt: Date.now() + 10 * 60 * 1000 });
  setCookie(response, stateCookie, transaction, 10 * 60, '/auth/callback');
  const loginHint = String(request.query.login_hint || '').trim();
  if (loginHint.length > 254) {
    response.status(400).send('Email address is too long.');
    return;
  }
  const authorizationUrl = oidc.buildAuthorizationUrl(oidcConfig, {
    client_id: process.env.SHOPIFY_ACCOUNT_CLIENT_ID,
    redirect_uri: callbackUrl,
    response_type: 'code',
    scope: process.env.SHOPIFY_ACCOUNT_SCOPE || 'openid email customer-account-api:full',
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ...(loginHint ? { login_hint: loginHint } : {})
  });
  response.redirect(authorizationUrl.href);
});

app.get('/auth/callback', async (request, response) => {
  if (!oidcConfig) {
    response.status(503).send('Shopify sign-in is not configured.');
    return;
  }
  const state = String(request.query.state || '');
  const transaction = unseal(cookieValue(request, stateCookie));
  if (!state || !transaction || typeof transaction.state !== 'string' || typeof transaction.nonce !== 'string' ||
      typeof transaction.verifier !== 'string' || typeof transaction.expiresAt !== 'number' ||
      state !== transaction.state || transaction.expiresAt <= Date.now()) {
    clearStateCookie(response);
    response.status(400).send('Login expired or could not be verified. Please start again.');
    return;
  }
  clearStateCookie(response);
  try {
    const tokens = await oidc.authorizationCodeGrant(
      oidcConfig,
      new URL(request.originalUrl, appOrigin),
      {
        expectedState: state,
        expectedNonce: transaction.nonce,
        pkceCodeVerifier: transaction.verifier
      }
    );
    const claims = tokens.claims();
    const email = normalizeEmail(claims && claims.email);
    if (!email || claims.email_verified !== true) {
      response.redirect('/?auth=unverified');
      return;
    }
    if (email !== adminEmail && !memberRecords.some(record => normalizeEmail(record.email) === email)) {
      response.redirect('/?auth=not-member');
      return;
    }
    setCookie(response, sessionCookie, seal({ email, expiresAt: Date.now() + sessionLifetime * 1000 }), sessionLifetime);
    response.redirect('/?auth=complete');
  } catch (error) {
    console.error('Shopify customer-account sign-in failed:', error instanceof Error ? error.name : 'Unknown error');
    response.redirect('/?auth=error');
  }
});

app.post('/auth/logout', (request, response) => {
  setCookie(response, sessionCookie, '', 0);
  response.status(204).end();
});

app.get('/api/me', requireSession, (request, response) => {
  const email = request.memberSession.email;
  if (email === adminEmail) {
    response.json({ role: 'admin' });
    return;
  }
  const member = memberRecords.find(record => normalizeEmail(record.email) === email);
  if (!member) {
    response.status(404).json({ error: 'No ICC record is associated with this verified account.' });
    return;
  }
  response.json({ role: 'member', member: publicMember(member) });
});

app.get('/api/admin/members', requireSession, requireAdmin, (request, response) => {
  const query = String(request.query.q || '').trim().toLowerCase();
  if (query.length < 2) {
    response.json([]);
    return;
  }
  const results = [];
  for (let index = 0; index < memberRecords.length && results.length < 50; index++) {
    const record = memberRecords[index];
    if (`${record.name || ''} ${record.email || ''}`.toLowerCase().includes(query)) {
      results.push({ id: index, name: record.name || '', email: record.email || '' });
    }
  }
  response.json(results);
});

app.get('/api/admin/members/:id', requireSession, requireAdmin, (request, response) => {
  const index = Number(request.params.id);
  if (!Number.isInteger(index) || index < 0 || index >= memberRecords.length) {
    response.status(404).json({ error: 'Member not found.' });
    return;
  }
  response.json(publicMember(memberRecords[index]));
});

app.use((request, response) => response.status(404).send('Not found.'));

const host = process.env.HOST || (authMode === 'shopify' ? '0.0.0.0' : '127.0.0.1');
app.listen(port, host, () => {
  console.log(`Moyee Wrapped ${authMode} server listening on ${host}:${port}`);
});
