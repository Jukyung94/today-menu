import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { parse } from 'dotenv';
import pg from 'pg';
const require = createRequire(import.meta.url);
const { ReplayResponseCipher } = require('../dist/idempotency/replay-response.cipher.js');
const directory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const settings = parse(readFileSync(resolve(directory, '.env')));
if (!settings.IDEMPOTENCY_SCOPE_SECRET) throw new Error('The stable replay encryption secret is required.');
const cipher = new ReplayResponseCipher(settings.IDEMPOTENCY_SCOPE_SECRET);
const client = new pg.Client({ connectionString: settings.DATABASE_URL, connectionTimeoutMillis: 10000 });
try {
  await client.connect();
  await client.query('BEGIN');
  const records = await client.query("SELECT id,response_body FROM idempotency_records WHERE request_path='/api/v1/auth/guest' AND response_body ? 'accessToken' FOR UPDATE");
  for (const row of records.rows) {
    await client.query('UPDATE idempotency_records SET response_body=$2::jsonb WHERE id=$1::uuid', [row.id, JSON.stringify(cipher.seal(row.response_body))]);
  }
  await client.query('COMMIT');
  console.log(JSON.stringify({ authReplaysEncrypted: records.rowCount }));
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error(JSON.stringify({ code: error.code || error.name }));
  process.exitCode = 1;
} finally { await client.end().catch(() => {}); }
