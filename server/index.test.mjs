import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, test } from 'node:test';

let serverProcess;
let baseUrl;

before(async () => {
  const portProbe = createServer();
  await new Promise((resolve, reject) => {
    portProbe.once('error', reject);
    portProbe.listen(0, '127.0.0.1', resolve);
  });
  const { port } = portProbe.address();
  await new Promise((resolve, reject) => portProbe.close(error => error ? reject(error) : resolve()));
  baseUrl = `http://127.0.0.1:${port}`;
  serverProcess = spawn(process.execPath, ['server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, AUTH_MODE: 'local', HOST: '127.0.0.1', PORT: String(port), APP_ORIGIN: baseUrl, NODE_ENV: 'test' },
    stdio: 'ignore'
  });

  const deadline = Date.now() + 5000;
  let lastStartupError;
  while (Date.now() < deadline) {
    if (serverProcess.exitCode !== null) throw new Error(`Test server exited with status ${serverProcess.exitCode}.`);
    try {
      const response = await fetch(`${baseUrl}/healthz`, { signal: AbortSignal.timeout(250) });
      if (response.ok) return;
    } catch (error) {
      lastStartupError = error;
    }
    await delay(50);
  }
  throw new Error('Test server did not start within 5 seconds.', { cause: lastStartupError });
});

after(async () => {
  if (!serverProcess || serverProcess.exitCode !== null) return;
  serverProcess.kill();
  await Promise.race([
    new Promise(resolve => serverProcess.once('exit', resolve)),
    delay(2000)
  ]);
});

test('serves the page in explicit local preview mode', async () => {
  const response = await fetch(`${baseUrl}/`);
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /window\.MOYEE_AUTH_MODE="local"/);
});

test('rejects unauthenticated member and admin API requests', async () => {
  const memberResponse = await fetch(`${baseUrl}/api/me`);
  const adminResponse = await fetch(`${baseUrl}/api/admin/members?q=al`);
  assert.equal(memberResponse.status, 401);
  assert.equal(adminResponse.status, 401);
  assert.equal(memberResponse.headers.get('cache-control'), 'no-store');
});

test('does not expose the private CSV as a static file', async () => {
  const response = await fetch(`${baseUrl}/member_wrapped_PRIVATE.csv`);
  assert.equal(response.status, 404);
});

test('does not present a local email gate as Shopify authentication', async () => {
  const response = await fetch(`${baseUrl}/auth/login`);
  assert.equal(response.status, 503);
});
