import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'dotenv';

const backendDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rootDirectory = resolve(backendDirectory, '..');
function update(path, values) {
  const source = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const remaining = new Map(Object.entries(values));
  const lines = source.replace(/\r\n/g, '\n').split('\n').map(line => {
    const key = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/)?.[1];
    if (!key || !remaining.has(key)) return line;
    const replacement = key + '=' + JSON.stringify(remaining.get(key));
    remaining.delete(key);
    return replacement;
  });
  for (const [key, value] of remaining) lines.push(key + '=' + JSON.stringify(value));
  writeFileSync(path + '.configure-tmp', lines.join('\n').replace(/\n*$/, '\n'), { mode: 0o600 });
  renameSync(path + '.configure-tmp', path);
}
const backendPath = resolve(backendDirectory, '.env');
const current = parse(readFileSync(backendPath));
const model = current.OLLAMA_MODEL || 'gpt-oss:20b';
const certificate = resolve(rootDirectory, 'data/certs/supabase-prod-ca-2021.crt').replaceAll('\\', '/');
function secureUrl(value) {
  const url = new URL(value);
  url.searchParams.set('sslmode', 'verify-full');
  url.searchParams.set('sslrootcert', certificate);
  return url.toString();
}
update(backendPath, {
  DATABASE_URL: secureUrl(current.DATABASE_URL),
  LLM_PROVIDER: 'OLLAMA',
  OLLAMA_BASE_URL: current.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
  OLLAMA_MODEL: model,
  ...(model.startsWith('gpt-oss') ? { OLLAMA_THINK_LEVEL: 'low' } : {}),
  OLLAMA_MAX_OUTPUT_TOKENS: '128',
  OLLAMA_TIMEOUT_MS: '8000',
  OLLAMA_TOTAL_BUDGET_MS: '8000',
  OLLAMA_BATCH_MAX_OUTPUT_TOKENS: '256',
  OLLAMA_KEEP_ALIVE: '10m',
  OLLAMA_WARMUP_ON_START: 'true',
  OLLAMA_CACHE_TTL_MS: '600000',
  OLLAMA_CACHE_MAX_ENTRIES: '256',
});
const dataPath = resolve(rootDirectory, 'data/.env');
const data = parse(readFileSync(dataPath));
update(dataPath, {
  DATABASE_URL: secureUrl(data.DATABASE_URL),
  DIRECT_URL: secureUrl(data.DIRECT_URL),
});
update(resolve(rootDirectory, 'web/.env.local'), {
  VITE_API_MODE: 'http',
  VITE_API_BASE_URL: '/api/v1',
});
console.log(JSON.stringify({ configured: ['backend/.env', 'web/.env.local'], llm: 'OLLAMA', model, webApiMode: 'http' }));
