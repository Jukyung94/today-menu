import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'dotenv';
const directory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const path = resolve(directory, '.env');
const source = readFileSync(path, 'utf8');
const current = parse(source);
const values = {
  OLLAMA_TIMEOUT_MS: '8000', OLLAMA_TOTAL_BUDGET_MS: '8000',
  OLLAMA_BATCH_MAX_OUTPUT_TOKENS: '256', OLLAMA_KEEP_ALIVE: '10m',
  OLLAMA_WARMUP_ON_START: 'true', OLLAMA_CACHE_TTL_MS: '600000',
  OLLAMA_CACHE_MAX_ENTRIES: '256',
};
const backup = resolve(directory, '../.legacy');
mkdirSync(backup, { recursive: true });
writeFileSync(resolve(backup, 'llm-performance-settings-before.json'), JSON.stringify(
  Object.fromEntries(Object.keys(values).map(key => [key, current[key] ?? null])), null, 2) + '\n');
const remaining = new Map(Object.entries(values));
const lines = source.replace(/\r\n/g, '\n').split('\n').map(line => {
  const key = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/)?.[1];
  if (!key || !remaining.has(key)) return line;
  const replacement = key + '=' + JSON.stringify(remaining.get(key));
  remaining.delete(key);
  return replacement;
});
for (const [key, value] of remaining) lines.push(key + '=' + JSON.stringify(value));
writeFileSync(path + '.llm-tmp', lines.join('\n').replace(/\n*$/, '\n'), { mode: 0o600 });
renameSync(path + '.llm-tmp', path);
console.log(JSON.stringify({ configured: 'backend/.env', modelUnchanged: true, ...values }));
