import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { parse } from 'dotenv';
const require = createRequire(import.meta.url);
require('ts-node/register/transpile-only');
require('reflect-metadata');
Object.assign(process.env, parse(readFileSync('.env')), { PERSISTENCE_ADAPTER: 'IN_MEMORY' });
const { BackendConfigService } = require('../src/database/backend-config.service.ts');
const { OllamaLlmProvider } = require('../src/llm/ollama-llm.provider.ts');
const { LlmService } = require('../src/llm/llm.service.ts');
const config = new BackendConfigService();
const provider = new OllamaLlmProvider(config);
const service = new LlmService(provider, config);
const inputs = [
  ['jeyuk', '제육덮밥', ['한식', '밥', '매콤한 맛', '든든한 식사']],
  ['bibimbap', '비빔밥', ['한식', '밥', '든든한 식사']],
  ['kimchi', '김치찌개', ['한식', '매콤한 맛', '든든한 식사']],
].map(([id, name, labels]) => ({
  food: { id, name, category: 'KOREAN', mealForm: 'RICE_BOWL', tastes: [], situations: [], attributes: [] },
  context: { contextVersion: 1 }, matchedLabels: labels,
}));
await provider.warmup();
const samples = [];
for (const stage of ['batch', 'cache-hit']) {
  const started = performance.now();
  const reasons = await service.createReasonsWithFallback(inputs);
  const generated = reasons.filter((reason, index) => reason !== inputs[index].matchedLabels.join(', ') + ' 조건과 잘 맞는 메뉴예요.').length;
  const sample = { stage, elapsedMs: +(performance.now() - started).toFixed(2), generatedReasons: generated };
  samples.push(sample);
  console.log(JSON.stringify(sample));
}
mkdirSync('.llm-benchmarks', { recursive: true });
writeFileSync('.llm-benchmarks/optimized-reasons.json', JSON.stringify({ model: config.ollamaModel, samples }, null, 2) + '\n');
if (samples.some(sample => sample.generatedReasons !== 3)) process.exitCode = 1;
