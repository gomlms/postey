#!/usr/bin/env node
// Our one shared Postey on Cloudflare (docs/self-hosting.md as one idempotent command). No secrets in this file.
//
//   with-secrets CLOUDFLARE_WORKERS_DEPLOY_TOKEN AGENTMAIL_INBOX -- node selfhost/deploy.mjs
//   node selfhost/deploy.mjs --check      # offline: the example configs still render with no placeholder left
//
// The token needs Account > D1 > Edit, Workers Scripts, Workers R2 Storage and Queues. After `git merge upstream/main`
// run it again: the configs are rendered from the upstream examples each time, migrations only add.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, copyFileSync, chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { strict as assert } from 'node:assert';

const root = join(import.meta.dirname, '..');
const INSTANCE = 'postey';
const SENDING_DOMAIN = 'autotenth.com'; // only the example address on the dashboard's API keys page
const WORKERS = ['send', 'api', 'inbound']; // deploy order: inbound binds api's Durable Object
const secretsFile = process.env.WSOS_SECRETS_FILE || join(homedir(), '.paseo/agent-secrets.env');
const codexFile = join(homedir(), '.codex/config.toml');

const appDir = (w) => join(root, 'apps/platform', w);

function render(example, values) {
  const out = example
    .replaceAll('<your D1 database id>', values.databaseId)
    .replaceAll('<your-subdomain>', values.subdomain)
    .replaceAll('<mail.example.com>', SENDING_DOMAIN)
    .replaceAll('<your Cloudflare account id>', values.accountId);
  const left = out.split('\n').filter((l) => !l.startsWith('#') && /<[^>]+>/.test(l));
  assert.equal(left.length, 0, `unfilled placeholder in config: ${left.join(' | ')}`);
  return out;
}

const example = (w) => readFileSync(join(appDir(w), 'wrangler.selfhost.example.toml'), 'utf8');

if (process.argv.includes('--check')) {
  for (const w of WORKERS) {
    const out = render(example(w), { databaseId: 'db-id', subdomain: 'sub', accountId: 'acct' });
    assert.match(out, new RegExp(`name = "${INSTANCE}-${w}"`));
    assert.match(out, /database_id = "db-id"/);
  }
  console.log('ok: all three configs render');
  process.exit(0);
}

const token = process.env.CLOUDFLARE_WORKERS_DEPLOY_TOKEN;
assert.ok(token, 'run through: with-secrets CLOUDFLARE_WORKERS_DEPLOY_TOKEN AGENTMAIL_INBOX -- node selfhost/deploy.mjs');

async function cf(method, path, body) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!json.success) {
    throw new Error(`${method} ${path.replace(/[0-9a-f]{32}/, '<account>')}: ${json.errors?.map((e) => e.message).join('; ')}`);
  }
  return json.result;
}

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || (await cf('GET', '/accounts'))[0].id;
const subdomain = (await cf('GET', `/accounts/${accountId}/workers/subdomain`)).subdomain;
const dashboardUrl = `https://${INSTANCE}-api.${subdomain}.workers.dev`;
const sendUrl = `https://${INSTANCE}-send.${subdomain}.workers.dev`;

const wranglerEnv = { ...process.env, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: accountId };
const wrangler = (w, args, input) =>
  execFileSync(join(root, 'node_modules/.bin/wrangler'), [...args, '-c', 'wrangler.selfhost.toml'], {
    cwd: appDir(w),
    env: wranglerEnv,
    input,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'inherit', 'inherit'],
  });

// 1. Resources (each one only when missing).
const list = await cf('GET', `/accounts/${accountId}/d1/database?name=${INSTANCE}-db`);
const db = list.find((d) => d.name === `${INSTANCE}-db`) ?? (await cf('POST', `/accounts/${accountId}/d1/database`, { name: `${INSTANCE}-db` }));
// The list is paged (20 by default): filter by name or an existing bucket looks missing.
const buckets = (await cf('GET', `/accounts/${accountId}/r2/buckets?name_contains=${INSTANCE}-bodies`)).buckets;
if (!buckets.some((b) => b.name === `${INSTANCE}-bodies`)) await cf('POST', `/accounts/${accountId}/r2/buckets`, { name: `${INSTANCE}-bodies` });
const queues = await cf('GET', `/accounts/${accountId}/queues?per_page=100`);
for (const name of [`${INSTANCE}-events-queue`, `${INSTANCE}-events-dlq`]) {
  if (!queues.some((q) => q.queue_name === name)) await cf('POST', `/accounts/${accountId}/queues`, { queue_name: name });
}

// 2. Configs (git-ignored), schema, dashboard build.
for (const w of WORKERS) {
  writeFileSync(join(appDir(w), 'wrangler.selfhost.toml'), render(example(w), { databaseId: db.uuid, subdomain, accountId }));
}
wrangler('api', ['d1', 'migrations', 'apply', `${INSTANCE}-db`, '--remote']);
execFileSync('bun', ['run', '--cwd', 'apps/platform/web', 'build'], { cwd: root, stdio: 'inherit' });

// 3. Lock the first sign-up BEFORE the dashboard is public.
const claimStatus = await fetch(`${dashboardUrl}/api/claim-status`)
  .then((r) => (r.ok ? r.json() : null))
  .catch(() => null);
const claimed = claimStatus?.claimed === true;
const claimToken = randomBytes(24).toString('hex');
if (!claimed) wrangler('api', ['secret', 'put', 'CLAIM_TOKEN'], claimToken);

// 4. Deploy and check.
for (const w of WORKERS) wrangler(w, ['deploy']);

async function waitOk(url) {
  for (let i = 0; i < 30; i++) {
    const ok = await fetch(url).then((r) => r.ok).catch(() => false);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 4000));
  }
  throw new Error(`no healthy answer from ${url}`);
}
await waitOk(`${dashboardUrl}/api/health`);
await waitOk(`${sendUrl}/health`);

// 5. Admin and API key, saved to the agent secrets file (never printed).
const stored = (name) =>
  readFileSync(secretsFile, 'utf8')
    .match(new RegExp(`^(?:export )?${name}=(.*)$`, 'gm'))
    ?.at(-1)
    ?.replace(/^[^=]*=/, '')
    .replace(/^(['"])(.*)\1$/, '$2');
const save = (name, value) => {
  if (stored(name) === value) return;
  const text = readFileSync(secretsFile, 'utf8');
  appendFileSync(secretsFile, `${text.endsWith('\n') ? '' : '\n'}${name}=${value}\n`);
  console.log(`saved ${name}`);
};

const email = stored('POSTEY_ADMIN_EMAIL') ?? process.env.AGENTMAIL_INBOX;
assert.ok(email?.includes('@'), 'AGENTMAIL_INBOX (the admin address) is not set');
const password = stored('POSTEY_ADMIN_PASSWORD') ?? randomBytes(24).toString('base64url');
save('POSTEY_ADMIN_EMAIL', email);
save('POSTEY_ADMIN_PASSWORD', password);
save('POSTEY_API_URL', sendUrl);
save('POSTEY_DASHBOARD_URL', dashboardUrl);

async function api(path, body, cookie) {
  const res = await fetch(`${dashboardUrl}/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`POST /api${path}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res;
}
// Ask again now the Worker is up: a failed pre-deploy check must not turn into a second claim.
const { claimed: nowClaimed } = await (await fetch(`${dashboardUrl}/api/claim-status`)).json();
if (!nowClaimed) await api('/auth/claim', { code: claimToken, email, password });
const login = await api('/auth/login', { email, password });
const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
if (!stored('POSTEY_API_KEY')) {
  const created = await (await api('/keys', { name: 'agents-mcp' }, cookie)).json();
  save('POSTEY_API_KEY', created.data.key);
}

// 6. The MCP connector Pavo reads (crates/wsosd/src/launch.rs CONNECTORS).
if (existsSync(codexFile) && !/^\[mcp_servers\.postey\]/m.test(readFileSync(codexFile, 'utf8'))) {
  const backup = `${codexFile}.bak-postey`;
  copyFileSync(codexFile, backup);
  chmodSync(backup, 0o600);
  appendFileSync(codexFile, `\n[mcp_servers.postey]\nurl = "${sendUrl}/api/mcp"\nbearer_token_env_var = "POSTEY_API_KEY"\n`);
  console.log(`added [mcp_servers.postey] to ${codexFile} (backup: ${backup})`);
}

console.log(`\nPostey is live.\n  dashboard ${dashboardUrl}\n  send API  ${sendUrl}\n  MCP       ${sendUrl}/api/mcp`);
