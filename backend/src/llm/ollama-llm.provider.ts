import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common'
import { BackendConfigService, LlmProviderMode } from '../database/backend-config.service'
import type { LlmProvider, LlmReasonInput } from './llm.provider'

interface ChatResponse {
  message?: { content?: unknown }
  load_duration?: number
  prompt_eval_duration?: number
  eval_duration?: number
  eval_count?: number
}

@Injectable()
export class OllamaLlmProvider implements LlmProvider, OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OllamaLlmProvider.name)
  private warmupController?: AbortController

  constructor(private readonly config: BackendConfigService) {}

  onApplicationBootstrap(): void {
    if (this.config.llmProvider !== LlmProviderMode.OLLAMA || !this.config.ollamaWarmupOnStart) return
    // Background only: cold model loading must not delay API readiness.
    void this.warmup()
  }

  onApplicationShutdown(): void {
    this.warmupController?.abort()
  }

  async warmup(): Promise<void> {
    const controller = new AbortController()
    this.warmupController = controller
    const timer = setTimeout(() => controller.abort(), 120_000)
    timer.unref()
    const started = Date.now()
    try {
      const response = await fetch(new URL('api/generate', this.baseUrl()), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.config.ollamaModel, prompt: '', stream: false,
          keep_alive: this.config.ollamaKeepAlive ?? '10m',
          options: { num_ctx: this.config.ollamaContextTokens },
        }),
      })
      if (!response.ok) throw new Error('warmup-http')
      const payload = await response.json() as { done?: boolean }
      this.logger.log(JSON.stringify({ event: 'ollama_warmup', ready: payload.done === true, durationMs: Date.now() - started }))
    } catch {
      this.logger.warn(JSON.stringify({ event: 'ollama_warmup', ready: false, durationMs: Date.now() - started }))
    } finally {
      clearTimeout(timer)
      if (this.warmupController === controller) this.warmupController = undefined
    }
  }

  async createReason(input: LlmReasonInput): Promise<string | null> {
    const content = await this.chat({
      messages: [
        { role: 'system', content: '한국어 추천 이유를 한 문장으로 작성하세요. 음식명·분류·조건 라벨만 사용하고 건강·알레르기·가격·위치 등 제공되지 않은 사실을 언급하지 마세요.' },
        { role: 'user', content: JSON.stringify(this.publicInput(input)) },
      ],
      tokens: this.config.ollamaMaxOutputTokens, timeoutMs: input.timeoutMs, mode: 'single',
    })
    return this.normalize(content)
  }

  async createReasons(inputs: LlmReasonInput[], timeoutMs?: number): Promise<Array<string | null>> {
    if (inputs.length === 0) return []
    const schema = {
      type: 'object',
      properties: { reasons: { type: 'array', items: { type: 'string' }, minItems: inputs.length, maxItems: inputs.length } },
      required: ['reasons'], additionalProperties: false,
    }
    const content = await this.chat({
      messages: [
        { role: 'system', content: '주어진 음식 순서대로 각 추천 이유를 한국어 한 문장씩 reasons 배열에 작성하세요. 음식명과 matchedLabels만 근거로 사용하고 건강·알레르기·가격·위치 등 제공되지 않은 사실을 언급하지 마세요.' },
        { role: 'user', content: JSON.stringify({ foods: inputs.map(input => this.publicInput(input)), schema }) },
      ],
      format: schema, tokens: this.config.ollamaBatchMaxOutputTokens ?? 256,
      timeoutMs, mode: 'batch',
    })
    try {
      const payload = JSON.parse(content ?? '') as { reasons?: unknown }
      if (!Array.isArray(payload.reasons) || payload.reasons.length !== inputs.length) return inputs.map(() => null)
      return payload.reasons.map(reason => this.normalize(reason))
    } catch {
      return inputs.map(() => null)
    }
  }

  private publicInput(input: LlmReasonInput) {
    return { name: input.food.name, category: input.food.category, matchedLabels: input.matchedLabels }
  }

  private normalize(content: unknown): string | null {
    if (typeof content !== 'string') return null
    const reason = content.trim().replace(/\s+/g, ' ')
    if (!reason || /알레르기|질병|의학|치료|건강/.test(reason)) return null
    return reason.slice(0, this.config.ollamaMaxReasonChars).trim() || null
  }

  private baseUrl(): string {
    return this.config.ollamaBaseUrl + '/'
  }

  private async chat(input: {
    messages: Array<{ role: string; content: string }>
    tokens: number
    timeoutMs?: number
    format?: unknown
    mode: 'single' | 'batch'
  }): Promise<string | null> {
    const timeoutMs = Math.max(1_000, Math.min(input.timeoutMs ?? this.config.ollamaTimeoutMs, this.config.ollamaTimeoutMs))
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    timer.unref()
    const started = Date.now()
    try {
      const response = await fetch(new URL('api/chat', this.baseUrl()), {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({
          model: this.config.ollamaModel, messages: input.messages, stream: false,
          options: { temperature: 0, num_predict: input.tokens, num_ctx: this.config.ollamaContextTokens },
          keep_alive: this.config.ollamaKeepAlive ?? '10m',
          ...(input.format ? { format: input.format } : {}),
          ...(this.config.ollamaThinkLevel ? { think: this.config.ollamaThinkLevel } : {}),
        }),
      })
      if (!response.ok) {
        this.logger.warn(JSON.stringify({ event: 'ollama_request', mode: input.mode, status: response.status, durationMs: Date.now() - started }))
        return null
      }
      const payload = await response.json() as ChatResponse
      this.logger.debug(JSON.stringify({
        event: 'ollama_request', mode: input.mode, durationMs: Date.now() - started,
        loadMs: Math.round((payload.load_duration ?? 0) / 1e6),
        promptMs: Math.round((payload.prompt_eval_duration ?? 0) / 1e6),
        generationMs: Math.round((payload.eval_duration ?? 0) / 1e6),
        outputTokens: payload.eval_count ?? 0,
      }))
      return typeof payload.message?.content === 'string' ? payload.message.content : null
    } catch {
      this.logger.warn(JSON.stringify({ event: 'ollama_request', mode: input.mode, outcome: controller.signal.aborted ? 'timeout' : 'transport_or_json_error', durationMs: Date.now() - started }))
      return null
    } finally {
      clearTimeout(timer)
    }
  }
}
