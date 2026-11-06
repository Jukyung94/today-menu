import { Injectable } from '@nestjs/common'
import { BackendConfigService } from '../database/backend-config.service'
import type { LlmProvider } from './llm.provider'

interface OllamaChatResponse {
  message?: { content?: unknown }
}

@Injectable()
export class OllamaLlmProvider implements LlmProvider {
  constructor(private readonly config: BackendConfigService) {}

  async createReason(input: {
    food: { name: string; category: string }
    context: unknown
    matchedLabels: string[]
    timeoutMs?: number
  }): Promise<string | null> {
    const timeoutMs = Math.max(
      1_000,
      Math.min(
        input.timeoutMs ?? this.config.ollamaTimeoutMs,
        this.config.ollamaTimeoutMs,
      ),
    )
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    timer.unref()
    try {
      const response = await fetch(
        new URL('api/chat', `${this.config.ollamaBaseUrl}/`),
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model: this.config.ollamaModel,
            messages: [
              {
                role: 'system',
                content:
                  '한국어로 음식 추천 이유를 한 문장만 작성하세요. 제공된 음식명, 음식 분류, 조건 라벨만 근거로 사용하세요. 알레르기, 질병, 영양, 건강, 가격, 위치, 개인 정보 또는 제공되지 않은 사실을 언급하지 마세요. 분석 과정이나 thinking을 출력하지 마세요.',
              },
              {
                role: 'user',
                content: JSON.stringify({
                  food: { name: input.food.name, category: input.food.category },
                  matchedLabels: input.matchedLabels,
                }),
              },
            ],
            stream: false,
            options: {
              temperature: 0,
              num_predict: this.config.ollamaMaxOutputTokens,
              num_ctx: this.config.ollamaContextTokens,
            },
            keep_alive: '1m',
            ...(this.config.ollamaThinkLevel
              ? { think: this.config.ollamaThinkLevel }
              : {}),
          }),
        },
      )
      if (!response.ok) {
        return null
      }
      const payload = (await response.json()) as OllamaChatResponse
      const content = payload.message?.content
      if (typeof content !== 'string') {
        return null
      }
      const reason = content.trim().replace(/\s+/g, ' ')
      if (!reason || containsUnsupportedClaim(reason)) {
        return null
      }
      return reason.slice(0, this.config.ollamaMaxReasonChars).trim() || null
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }
}

function containsUnsupportedClaim(value: string): boolean {
  return /알레르기|질병|의학|치료|건강/.test(value)
}
