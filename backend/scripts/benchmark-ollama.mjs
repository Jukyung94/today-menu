import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'dotenv';
import { performance } from 'node:perf_hooks';

const directory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const settings = parse(readFileSync(resolve(directory, '.env')));
const base = settings.OLLAMA_BASE_URL;
const model = settings.OLLAMA_MODEL;
if (!base || !model) throw new Error('Configure the existing local Ollama model first.');
const foods = [
  { name: '제육덮밥', category: 'KOREAN', matchedLabels: ['한식', '밥', '매콤한 맛', '든든한 식사'] },
  { name: '비빔밥', category: 'KOREAN', matchedLabels: ['한식', '밥', '든든한 식사'] },
  { name: '김치찌개', category: 'KOREAN', matchedLabels: ['한식', '매콤한 맛', '든든한 식사'] },
];
const system = '한국어로 음식 추천 이유를 한 문장만 작성하세요. 제공된 음식명, 음식 분류, 조건 라벨만 근거로 사용하세요. 알레르기, 질병, 영양, 건강, 가격, 위치, 개인 정보 또는 제공되지 않은 사실을 언급하지 마세요. 분석 과정이나 thinking을 출력하지 마세요.';
const records = [];
async function request(label, body) {
  console.log(JSON.stringify({ stage: label, state: 'started' }));
  const started = performance.now();
  const response = await fetch(new URL('/api/chat', base), {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model, stream: false, keep_alive: '10m',
      options: { num_ctx: 2048, temperature: 0, num_predict: 128 },
      ...(settings.OLLAMA_THINK_LEVEL ? { think: settings.OLLAMA_THINK_LEVEL } : {}),
      ...body,
    }),
    signal: AbortSignal.timeout(90000),
  });
  const value = await response.json();
  const result = {
    stage: label, status: response.status, wallMs: Math.round(performance.now() - started),
    loadMs: Math.round((value.load_duration || 0) / 1e6),
    promptMs: Math.round((value.prompt_eval_duration || 0) / 1e6),
    generationMs: Math.round((value.eval_duration || 0) / 1e6),
    generatedTokens: value.eval_count,
    tokensPerSecond: value.eval_duration ? +(value.eval_count / (value.eval_duration / 1e9)).toFixed(1) : null,
    contentPresent: !!value.message?.content?.trim(), doneReason: value.done_reason,
  };
  records.push(result);
  console.log(JSON.stringify(result));
  if (!response.ok) throw new Error('Ollama HTTP ' + response.status);
}
const ps = await (await fetch(new URL('/api/ps', base))).json();
console.log(JSON.stringify({ model, initiallyLoaded: ps.models?.map(m => m.name) || [] }));
await request('first-single', {
  messages: [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify({ food: { name: foods[0].name, category: foods[0].category }, matchedLabels: foods[0].matchedLabels }) }],
});
const loaded = await (await fetch(new URL('/api/ps', base))).json();
console.log(JSON.stringify({ loaded: loaded.models?.map(m => ({ name: m.name, bytes: m.size, vramBytes: m.size_vram, context: m.context_length })) }));
for (const [index, food] of foods.entries()) {
  await request('warm-single-' + index, {
    messages: [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify({ food: { name: food.name, category: food.category }, matchedLabels: food.matchedLabels }) }],
  });
}
const schema = {
  type: 'object', properties: { reasons: { type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 3 } },
  required: ['reasons'], additionalProperties: false,
};
await request('warm-batch', {
  messages: [
    { role: 'system', content: '주어진 음식 순서대로 각 추천 이유를 한국어 한 문장씩 reasons 배열에 작성하세요. 음식명과 matchedLabels만 근거로 사용하고 건강·알레르기·가격·위치 등 제공되지 않은 사실을 언급하지 마세요.' },
    { role: 'user', content: JSON.stringify({ foods, schema }) },
  ],
  format: schema, options: { num_ctx: 2048, temperature: 0, num_predict: 256 },
});
const report = { model, initiallyLoaded: ps.models?.map(m => m.name) || [], records, warmSequentialMs: records.filter(r => r.stage.startsWith('warm-single')).reduce((sum, r) => sum + r.wallMs, 0) };
const output = resolve(directory, '.llm-benchmarks');
mkdirSync(output, { recursive: true });
writeFileSync(resolve(output, 'ollama-latency-baseline.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ report: 'backend/.llm-benchmarks/ollama-latency-baseline.json', warmSequentialMs: report.warmSequentialMs, warmBatchMs: records.at(-1).wallMs }));
