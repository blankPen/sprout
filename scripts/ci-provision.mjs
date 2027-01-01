#!/usr/bin/env node
// Provision Cloudflare resources during Workers Builds, then let the normal
// `wrangler deploy` step run. Locally (no WORKERS_CI) this is a no-op unless
// --force is passed.
//
//   node scripts/ci-provision.mjs            # CI: ensure D1 + apply migrations
//   node scripts/ci-provision.mjs --force    # do the same on a logged-in machine
//   node scripts/ci-provision.mjs --force --deploy   # ... and deploy
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const force = args.has('--force');
const deploy = args.has('--deploy');
const isCi = process.env.WORKERS_CI === '1' || process.env.WORKERS_CI === 'true' || process.env.CI === 'true' && Boolean(process.env.WORKERS_CI_BUILD_UUID);
if (!isCi && !force) {
  console.log('[ci-provision] not running in Workers Builds; skipping Cloudflare provisioning.');
  process.exit(0);
}

const cfgPath = join(root, 'wrangler.toml');
const DB_NAME = 'sprout-sync';
const PLACEHOLDER = /database_id\s*=\s*"[^"]*"/;

function wrangler(cliArgs, opts = {}) {
  return execFileSync('npx', ['--no-install', 'wrangler', ...cliArgs], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' },
    ...opts,
  });
}

function fail(msg) {
  console.error(`[ci-provision] ${msg}`);
  process.exit(1);
}

let databaseId = null;
try {
  const raw = wrangler(['d1', 'list', '--json']).trim();
  const start = raw.indexOf('[');
  const list = JSON.parse(raw.slice(start));
  const found = list.find((d) => d.name === DB_NAME || d.database_name === DB_NAME);
  if (found) databaseId = found.uuid ?? found.database_id ?? found.id ?? null;
} catch (e) {
  console.warn('[ci-provision] could not list D1 databases:', (e.stderr || e.message || String(e)).toString().trim().slice(0, 400));
}

if (!databaseId) {
  console.log(`[ci-provision] creating D1 database ${DB_NAME}...`);
  try {
    const out = wrangler(['d1', 'create', DB_NAME]);
    const m = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(out);
    if (m) databaseId = m[0];
    console.log(out.trim());
  } catch (e) {
    fail(`could not create D1 database. One-time fallback: create a D1 database named "${DB_NAME}" in the Cloudflare dashboard and set its id in wrangler.toml. Details: ${(e.stderr || e.message || String(e)).toString().trim().slice(0, 600)}`);
  }
}
if (!databaseId) fail(`could not determine the id of D1 database "${DB_NAME}"`);
console.log(`[ci-provision] D1 ${DB_NAME} -> ${databaseId}`);

const toml = readFileSync(cfgPath, 'utf8');
if (!PLACEHOLDER.test(toml)) fail('wrangler.toml has no database_id line to patch');
const patched = toml.replace(PLACEHOLDER, `database_id = "${databaseId}"`);
if (patched !== toml) writeFileSync(cfgPath, patched, 'utf8');

try {
  // Idempotent: wrangler records applied migrations in the d1_migrations table.
  const out = wrangler(['d1', 'migrations', 'apply', 'DB', '--remote']);
  console.log(out.trim());
} catch (e) {
  fail(`could not apply D1 migrations: ${(e.stderr || e.message || String(e)).toString().trim().slice(0, 800)}`);
}

if (deploy) {
  try {
    const out = wrangler(['deploy']);
    console.log(out.trim());
  } catch (e) {
    fail(`wrangler deploy failed: ${(e.stderr || e.message || String(e)).toString().trim().slice(0, 800)}`);
  }
}
