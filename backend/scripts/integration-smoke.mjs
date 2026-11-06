import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { parse } from 'dotenv';
import pg from 'pg';

const backend = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(backend, '..');
const settings = parse(readFileSync(resolve(backend, '.env')));
assert.equal(settings.PERSISTENCE_ADAPTER, 'DATABASE', 'Configure the database adapter before this live smoke test.');
const port = Number(process.env.SMOKE_PORT || 14000);
const base = 'http://127.0.0.1:' + port + '/api/v1';
const runId = randomUUID();
let child, token;
const headers = (key) => ({
  'content-type': 'application/json', 'user-agent': 'TodayMenu-Integration-Smoke',
  ...(token ? { authorization: 'Bearer ' + token } : {}),
  ...(key ? { 'idempotency-key': runId + '-' + key } : {}),
});
async function call(path, { body, key, status = 200 } = {}) {
  const response = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST', headers: headers(key),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(40000),
  });
  const payload = await response.json();
  assert.equal(response.status, status, path + ' returned ' + response.status + ' (' + (payload.error?.code || 'no error code') + ')');
  return { body: payload, replayed: response.headers.get('idempotency-replayed') === 'true' };
}
async function start() {
  child = spawn(process.execPath, ['dist/main.js'], {
    cwd: backend, env: { ...process.env, PORT: String(port) }, stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('Smoke Backend exited before becoming ready.');
    try {
      const response = await fetch(base + '/health', { signal: AbortSignal.timeout(500) });
      if (response.ok) return;
    } catch {}
    await delay(200);
  }
  throw new Error('Smoke Backend did not become ready.');
}
async function stop() {
  if (!child || child.exitCode !== null) return;
  const stopped = new Promise(resolveExit => child.once('exit', resolveExit));
  child.kill();
  await stopped;
}
try {
  if (settings.LLM_PROVIDER === 'OLLAMA') {
    const response = await fetch(new URL('/api/generate', settings.OLLAMA_BASE_URL), {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: settings.OLLAMA_MODEL, prompt: '', stream: false, keep_alive: '10m', options: { num_ctx: Number(settings.OLLAMA_CONTEXT_TOKENS || 2048) } }),
      signal: AbortSignal.timeout(120000),
    });
    assert(response.ok, 'Ollama model warmup failed.');
    const warm = await response.json();
    assert.equal(warm.done, true);
    console.log(JSON.stringify({ stage: 'ollama-warmed', model: settings.OLLAMA_MODEL }));
  }
  await start();
  const guest = await call('/auth/guest', { body: {}, key: 'guest', status: 201 });
  token = guest.body.accessToken;
  assert(token);
  const actorId = guest.body.actor.id;
  const replay = await call('/auth/guest', { body: {}, key: 'guest', status: 201 });
  assert(replay.replayed);
  assert.equal(replay.body.accessToken, token);
  let session = (await call('/recommendation-sessions', { body: { mode: 'GUIDED', locale: 'ko-KR' }, key: 'session', status: 201 })).body;
  console.log(JSON.stringify({ stage: 'guest-and-session-created' }));
  for (const [key, values] of [
    ['category', ['KOREAN']], ['mealForm', ['RICE_BOWL']],
    ['tastes', ['SPICY']], ['situation', ['HEARTY']],
  ]) {
    session = (await call('/recommendation-sessions/' + session.sessionId + '/answers', {
      body: { sessionVersion: session.version, questionKey: key, selectedValues: values },
      key: 'answer-' + key,
    })).body;
  }
  assert.equal(session.status, 'COMPLETED');
  assert.equal(session.recommendations.length, 3);
  const generatedReasons = session.recommendations.filter(item => {
    const fallback = item.matchedTags.length
      ? item.matchedTags.map(tag => tag.label).join(', ') + ' 조건과 잘 맞는 메뉴예요.'
      : '다양하게 즐길 수 있는 오늘의 메뉴로 골랐어요.';
    return item.reason !== fallback;
  }).length;
  if (settings.LLM_PROVIDER === 'OLLAMA') assert(generatedReasons > 0, 'All reasons fell back; verify Ollama output or inference budget.');
  const first = session.recommendations[0];
  await call('/recommendation-feedback', { body: { resultId: first.resultId, actionType: 'SELECTED', rating: 5 }, key: 'feedback', status: 201 });
  const mealBody = { recommendationResultId: first.resultId, rating: 5, note: 'Integration smoke fixture: ' + runId, eatenAt: new Date().toISOString() };
  const meal = await call('/meal-logs', { body: mealBody, key: 'meal', status: 201 });
  const mealReplay = await call('/meal-logs', { body: mealBody, key: 'meal', status: 201 });
  assert(mealReplay.replayed);
  assert.equal(mealReplay.body.mealLogId, meal.body.mealLogId);
  const conflict = await call('/meal-logs', { body: { ...mealBody, rating: 4 }, key: 'meal', status: 409 });
  assert.equal(conflict.body.error.code, 'IDEMPOTENCY_KEY_REUSED');
  const before = await call('/meal-logs');
  assert.equal(before.body.total, 1);
  assert.equal(before.body.items[0].food.name, first.food.name);
  console.log(JSON.stringify({ stage: 'recommendation-and-meal-persisted', generatedReasons }));
  await stop();
  await start();
  const after = await call('/meal-logs');
  assert.equal(after.body.total, 1);
  assert.equal(after.body.items[0].mealLogId, meal.body.mealLogId);
  const restored = await call('/recommendation-sessions/' + session.sessionId);
  assert.deepEqual(restored.body, session);
  const restartedReplay = await call('/meal-logs', { body: mealBody, key: 'meal', status: 201 });
  assert(restartedReplay.replayed);
  assert.equal(restartedReplay.body.mealLogId, meal.body.mealLogId);
  const client = new pg.Client({ connectionString: settings.DATABASE_URL, connectionTimeoutMillis: 10000 });
  try {
    await client.connect();
    const check = await client.query("SELECT (SELECT count(*)::int FROM meal_logs WHERE actor_id=$1) AS meals, (SELECT count(*)::int FROM recommendation_results r JOIN recommendation_sessions s ON s.id=r.session_id WHERE s.actor_id=$1) AS results, (SELECT count(*)::int FROM guest_access_tokens WHERE actor_id=$1) AS tokens, has_schema_privilege(current_user,'public','CREATE') AS can_create", [actorId]);
    assert.deepEqual(check.rows[0], { meals: 1, results: 3, tokens: 1, can_create: false });
  } finally { await client.end(); }
  const report = { passed: true, runId, actorId, sessionId: session.sessionId, mealLogId: meal.body.mealLogId, recommendations: 3, generatedReasons, guestSurvivesRestart: true, sessionSurvivesRestart: true, mealSurvivesRestart: true, replaySurvivesRestart: true, duplicateMealPrevented: true, runtimeDdlDenied: true, fixtures: 'One test guest and its recommendation/meal records are retained in the development database.' };
  const directory = resolve(root, '.legacy');
  if (!existsSync(directory)) mkdirSync(directory, { recursive: true });
  writeFileSync(resolve(directory, 'last-integration-smoke.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
} catch (error) {
  console.error(JSON.stringify({ passed: false, code: error.code || error.name, message: String(error.message).replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted]') }));
  process.exitCode = 1;
} finally { await stop(); }
