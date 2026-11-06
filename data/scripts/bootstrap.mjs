import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'dotenv';
import pg from 'pg';

const dataDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rootDirectory = resolve(dataDirectory, '..');
const dataPath = resolve(dataDirectory, '.env');
const backendPath = resolve(rootDirectory, 'backend/.env');
const load = (path) => existsSync(path) ? parse(readFileSync(path)) : {};
const data = load(dataPath), backend = load(backendPath);
const adminUrl = process.env.SUPABASE_ADMIN_DIRECT_URL || data.SUPABASE_ADMIN_DIRECT_URL || data.DIRECT_URL || data.DATABASE_URL;
if (!adminUrl) throw new Error('Configure an administrative database connection in data/.env first.');
if (!process.argv.includes('--apply')) {
  console.log('Use --apply to bootstrap the application roles and update ignored local .env files. No changes made.');
  process.exit(0);
}

function roleUrl(role, password) {
  const url = new URL(adminUrl);
  const original = decodeURIComponent(url.username);
  if (url.hostname.endsWith('.pooler.supabase.com')) {
    const separator = original.indexOf('.');
    if (separator < 0) throw new Error('The Session-pooler username needs its project suffix.');
    url.username = role + original.slice(separator);
  } else url.username = role;
  url.password = password;
  url.searchParams.set('sslmode', 'verify-full');
  url.searchParams.set('sslrootcert', resolve(dataDirectory, 'certs/supabase-prod-ca-2021.crt').replaceAll('\\', '/'));
  return url.toString();
}

function rolePassword(role) {
  for (const value of [data.DIRECT_URL, data.DATABASE_URL, backend.DATABASE_URL]) {
    if (!value) continue;
    const url = new URL(value);
    if (decodeURIComponent(url.username).split('.')[0] === role) return decodeURIComponent(url.password);
  }
}

function updateEnv(path, entries) {
  const original = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const remaining = new Map(Object.entries(entries));
  const lines = original.replace(/\r\n/g, '\n').split('\n').map((line) => {
    const key = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/)?.[1];
    if (!key || !remaining.has(key)) return line;
    const next = key + '=' + JSON.stringify(remaining.get(key));
    remaining.delete(key);
    return next;
  });
  for (const [key, value] of remaining) lines.push(key + '=' + JSON.stringify(value));
  const temporary = path + '.bootstrap-tmp';
  writeFileSync(temporary, lines.join('\n').replace(/\n*$/, '\n'), { mode: 0o600 });
  renameSync(temporary, path);
}

const secureAdminUrl = new URL(adminUrl);
secureAdminUrl.searchParams.set('sslmode', 'verify-full');
secureAdminUrl.searchParams.set('sslrootcert', resolve(dataDirectory, 'certs/supabase-prod-ca-2021.crt').replaceAll('\\', '/'));
const client = new pg.Client({ connectionString: secureAdminUrl.toString(), connectionTimeoutMillis: 10000, query_timeout: 30000 });
try {
  await client.connect();
  const administrator = await client.query('SELECT rolcreaterole FROM pg_roles WHERE rolname=current_user');
  if (!administrator.rows[0]?.rolcreaterole) throw new Error('Provide an administrative SUPABASE_ADMIN_DIRECT_URL; runtime and migrator accounts cannot bootstrap roles.');
  const existing = await client.query("SELECT rolname FROM pg_roles WHERE rolname IN ('today_menu_migrator','today_menu_runtime')");
  const names = new Set(existing.rows.map((r) => r.rolname));
  const passwords = {};
  for (const role of ['today_menu_migrator', 'today_menu_runtime']) {
    passwords[role] = rolePassword(role);
    if (names.has(role) && !passwords[role]) throw new Error('Existing role credentials must be provided in ignored .env files. Passwords will not be reset.');
    passwords[role] ||= randomBytes(32).toString('hex');
  }
  const backup = resolve(rootDirectory, '.legacy', 'supabase-bootstrap-' + new Date().toISOString().replace(/[:.]/g, '-'));
  mkdirSync(backup, { recursive: true, mode: 0o700 });
  if (existsSync(dataPath)) writeFileSync(resolve(backup, 'data.env'), readFileSync(dataPath), { mode: 0o600 });
  if (existsSync(backendPath)) writeFileSync(resolve(backup, 'backend.env'), readFileSync(backendPath), { mode: 0o600 });
  const migrationUrl = roleUrl('today_menu_migrator', passwords.today_menu_migrator);
  const runtimeUrl = roleUrl('today_menu_runtime', passwords.today_menu_runtime);
  writeFileSync(resolve(backup, 'roles.env'), 'DIRECT_URL=' + JSON.stringify(migrationUrl) + '\nDATABASE_URL=' + JSON.stringify(runtimeUrl) + '\n', { mode: 0o600 });
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout = '10s'");
  for (const [role, password] of Object.entries(passwords)) {
    await client.query('SELECT set_config($1, $2, true)', ['today_menu.' + role + '_password', password]);
  }
  await client.query(readFileSync(resolve(dataDirectory, 'supabase/bootstrap.sql'), 'utf8'));
  await client.query('COMMIT');
  updateEnv(dataPath, { DIRECT_URL: migrationUrl, DATABASE_URL: runtimeUrl });
  updateEnv(backendPath, {
    DATABASE_URL: runtimeUrl, PERSISTENCE_ADAPTER: 'DATABASE',
    AUTH_PROVIDER: 'GUEST_ONLY', STORAGE_PROVIDER: 'IN_MEMORY',
    IDEMPOTENCY_SCOPE_SECRET: backend.IDEMPOTENCY_SCOPE_SECRET || randomBytes(32).toString('hex'),
  });
  console.log(JSON.stringify({ bootstrap: 'completed', migrationRole: 'today_menu_migrator', runtimeRole: 'today_menu_runtime', configurationUpdated: ['data/.env', 'backend/.env'], credentialBackup: 'ignored .legacy directory' }));
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  const safeMessage = String(error.message).replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted connection]').replace(/[a-f0-9]{32,}/gi, '[redacted]');
  console.error(JSON.stringify({ bootstrap: 'failed', code: error.code || error.name, message: safeMessage, position: error.position }));
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
