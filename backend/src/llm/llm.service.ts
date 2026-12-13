import { Inject, Injectable, Logger } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { BackendConfigService, LlmProviderMode } from '../database/backend-config.service'
import { LLM_PROVIDER, type LlmProvider, type LlmReasonInput } from './llm.provider'

@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name)
  private readonly cache = new Map<string, { reason: string; expiresAt: number }>()
  private readonly pending = new Map<string, Promise<Array<string | null>>>()

  constructor(
    @Inject(LLM_PROVIDER) private readonly provider: LlmProvider,
    private readonly config: BackendConfigService,
  ) {}

  async createReasonWithFallback(input: LlmReasonInput, timeoutMs?: number): Promise<string> {
    try {
      const generated = await this.provider.createReason({ ...input, timeoutMs })
      if (generated?.trim()) return generated.trim()
    } catch {}
    return this.fallback(input.matchedLabels)
  }

  async createReasonsWithFallback(inputs: LlmReasonInput[]): Promise<string[]> {
    const started = Date.now()
    const results = inputs.map(input => this.fallback(input.matchedLabels))
    if (this.config.llmProvider === LlmProviderMode.DISABLED || inputs.length === 0) return results
    const missing: Array<{ index: number; key: string; input: LlmReasonInput }> = []
    let hits = 0
    for (const [index, input] of inputs.entries()) {
      const key = this.cacheKey(input)
      const cached = this.cache.get(key)
      if (cached && cached.expiresAt > Date.now()) {
        results[index] = cached.reason
        hits++
      } else {
        this.cache.delete(key)
        missing.push({ index, key, input })
      }
    }
    let generated = 0
    if (missing.length) {
      const requestKey = missing.map(item => item.key).join(':')
      let work = this.pending.get(requestKey)
      if (!work) {
        work = this.generate(missing.map(item => item.input)).then(reasons => {
          for (const [index, reason] of reasons.entries()) {
            if (reason?.trim()) this.remember(missing[index].key, reason.trim())
          }
          return reasons
        })
        this.pending.set(requestKey, work)
      }
      try {
        const reasons = await work
        for (const [index, item] of missing.entries()) {
          if (reasons[index]?.trim()) {
            results[item.index] = reasons[index]!.trim()
            generated++
          }
        }
      } finally {
        if (this.pending.get(requestKey) === work) this.pending.delete(requestKey)
      }
    }
    this.logger.debug(JSON.stringify({
      event: 'llm_reasons', items: inputs.length, cacheHits: hits, generated,
      fallback: inputs.length - hits - generated, durationMs: Date.now() - started,
    }))
    return results
  }

  private async generate(inputs: LlmReasonInput[]): Promise<Array<string | null>> {
    const budget = this.config.ollamaTotalBudgetMs
    if (this.provider.createReasons) {
      try {
        const generated = await this.provider.createReasons(inputs, Math.min(budget, this.config.ollamaTimeoutMs))
        return inputs.map((_, index) => generated[index]?.trim() || null)
      } catch {
        // Never turn a failed batch into three slow retries.
        return inputs.map(() => null)
      }
    }
    // Retain compatibility with non-Ollama providers implementing single reasons.
    const reasons: Array<string | null> = inputs.map(() => null)
    const deadline = Date.now() + budget
    let next = 0
    const worker = async () => {
      while (next < inputs.length) {
        const index = next++
        const remaining = deadline - Date.now()
        if (remaining < 1_000) return
        try {
          reasons[index] = await this.provider.createReason({
            ...inputs[index], timeoutMs: Math.min(this.config.ollamaTimeoutMs, remaining),
          })
        } catch {}
      }
    }
    await Promise.all(Array.from({ length: Math.min(this.config.ollamaMaxConcurrency, inputs.length) }, worker))
    return reasons
  }

  private cacheKey(input: LlmReasonInput): string {
    // These are the complete public inputs seen by the prompt. Do not key by
    // actor ID, coordinates, token, or mutable session version.
    return createHash('sha256').update(JSON.stringify([
      'reasons-batch-v1', this.config.llmProvider, this.config.ollamaModel,
      input.food.id, input.food.name, input.food.category, input.matchedLabels,
    ])).digest('hex')
  }

  private remember(key: string, reason: string): void {
    const ttl = this.config.ollamaCacheTtlMs ?? 600_000
    if (ttl === 0) return
    const maximum = this.config.ollamaCacheMaxEntries ?? 256
    this.cache.delete(key)
    while (this.cache.size >= maximum) {
      const oldest = this.cache.keys().next().value
      if (oldest === undefined) break
      this.cache.delete(oldest)
    }
    this.cache.set(key, { reason, expiresAt: Date.now() + ttl })
  }

  private fallback(labels: string[]): string {
    return labels.length ? labels.join(', ') + ' 조건과 잘 맞는 메뉴예요.' : '다양하게 즐길 수 있는 오늘의 메뉴로 골랐어요.'
  }
}
