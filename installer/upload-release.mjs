#!/usr/bin/env node
/**
 * Upload installer/dist to the postey-releases R2 bucket under current/.
 *
 *   node installer/upload-release.mjs           # remote bucket (wrangler auth)
 *   node installer/upload-release.mjs --local   # local dev bucket for
 *                                               # `wrangler dev` of home-api
 *
 * Each release's workers and migrations go to a write-once folder,
 * releases/v<version>/ (an upload refuses to replace a finished one), and
 * current/manifest.json - written LAST - points at
 * it (`prefix`). A failed upload therefore leaves the previous release fully
 * intact, and a deploy that read the manifest keeps reading one consistent
 * release while a new one uploads. Assets are hash-addressed (immutable).
 * The same files are also copied to current/ for home-api builds that
 * predate `prefix`.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseChangelog, readChangelog } from './changelog.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'installer/dist');
const HOME_API = path.join(ROOT, 'apps/home/api');
const LOCAL = process.argv.includes('--local');
const BUCKET = 'postey-releases';

function put(key, filePath) {
  const args = [
    'wrangler',
    'r2',
    'object',
    'put',
    `${BUCKET}/${key}`,
    `--file=${filePath}`,
    ...(LOCAL ? ['--local', '--persist-to', path.join(HOME_API, '.wrangler/state')] : ['--remote']),
  ];
  const res = spawnSync('bunx', args, { cwd: HOME_API, stdio: 'pipe' });
  if (res.status !== 0) {
    console.error(`✗ upload failed for ${key}\n${res.stderr}`);
    process.exit(1);
  }
}

const manifest = JSON.parse(readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
console.log(`==> Uploading release v${manifest.version} (${LOCAL ? 'local' : 'remote'})`);

// Every check runs before the first byte is uploaded.
const changelog = parseChangelog(readChangelog()).entries;
if (changelog[0]?.version !== manifest.version) {
  console.error(
    `✗ CHANGELOG.md newest entry is ${changelog[0]?.version ?? 'missing'}, expected ${manifest.version} - ` +
      'run via bun run postey:release, which promotes the Unreleased section'
  );
  process.exit(1);
}
const changelogPath = path.join(DIST, 'changelog.json');
writeFileSync(changelogPath, JSON.stringify(changelog));

const prefix = `releases/v${manifest.version}/`;

/* releases/v<version>/ is write-once: a published version is never
 * replaced in place, so what an instance deployed stays what that version
 * is. Its manifest is written last, so a half-finished upload can be
 * re-run; a finished one can't be overwritten. */
function exists(key) {
  const probe = path.join(DIST, '.exists-probe');
  const res = spawnSync(
    'bunx',
    [
      'wrangler',
      'r2',
      'object',
      'get',
      `${BUCKET}/${key}`,
      `--file=${probe}`,
      ...(LOCAL ? ['--local', '--persist-to', path.join(HOME_API, '.wrangler/state')] : ['--remote']),
    ],
    { cwd: HOME_API, stdio: 'pipe' }
  );
  return res.status === 0;
}
if (exists(`${prefix}manifest.json`)) {
  console.error(
    `✗ v${manifest.version} is already published at ${prefix} - releases are write-once. Bump the version.`
  );
  process.exit(1);
}
const release = [
  ...['api-worker.js', 'send-worker.js', 'inbound-worker.js'].map((w) => [w, path.join(DIST, w)]),
  ...manifest.migrations.map((m) => [`migrations/${m}`, path.join(DIST, 'migrations', m)]),
  ['changelog.json', changelogPath],
];

const assets = readdirSync(path.join(DIST, 'assets'));
for (const hash of assets) {
  put(`current/assets/${hash}`, path.join(DIST, 'assets', hash));
}
console.log(`  ${assets.length} assets`);
for (const [name, file] of release) {
  put(`${prefix}${name}`, file);
  console.log(`  ${prefix}${name}`);
}
// Legacy layout for home-api builds without `prefix` support.
for (const [name, file] of release) put(`current/${name}`, file);
console.log('  current/ (legacy copies)');

const pointer = path.join(DIST, 'manifest.pointer.json');
writeFileSync(pointer, JSON.stringify({ ...manifest, prefix }, null, 2));
// The version's own manifest marks it published (checked above).
put(`${prefix}manifest.json`, pointer);
put('current/manifest.json', pointer);
console.log('  current/manifest.json');
console.log('\n✓ Release published');
