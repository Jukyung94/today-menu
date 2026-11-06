import { Inject, Injectable } from '@nestjs/common'
import {
  BackendConfigService,
  LlmProviderMode,
} from '../database/backend-config.service'
import type { Food, RecommendationContext } from '../recommendation/recommendation.types'
import { LLM_PROVIDER, type LlmProvider } from './llm.provider'

@Injectable()
export class LlmService {
  constructor(
    @Inject(LLM_PROVIDER)
    private readonly provider: LlmProvider,
    private readonly config: BackendConfigService,
  ) {}

  async createReasonWithFallback(input: {
    food: Food
    context: RecommendationContext
    matchedLabels: string[]
  }, timeoutMs?: number): Promise<string> {
    try {
      const generated = await this.provider.createReason({ ...input, timeoutMs })
      if (generated?.trim()) {
        return generated.trim()
      }
    } catch {
      // LLM failures must never block rule-based recommendations.
    }

    return this.fallback(input.matchedLabels)
  }

  /**
   * Candidate selection remains rule-based. This budget only bounds optional
   * local wording generation, so a cold or unavailable model cannot multiply
   * one recommendation response's latency.
   */
  async createReasonsWithFallback(
    inputs: Array<{
      food: Food
      context: RecommendationContext
      matchedLabels: string[]
    }>,
  ): Promise<string[]> {
    const results = inputs.map((input) => this.fallback(input.matchedLabels))
    if (this.config.llmProvider === LlmProviderMode.DISABLED) {
      return results
    }
    const deadline = Date.now() + this.config.ollamaTotalBudgetMs
    let nextIndex = 0
    const worker = async (): Promise<void> => {
      while (nextIndex < inputs.length) {
        const index = nextIndex
        nextIndex += 1
        const remaining = deadline - Date.now()
        if (remaining < 1_000) {
          return
        }
        results[index] = await this.createReasonWithFallback(
          inputs[index],
          Math.min(this.config.ollamaTimeoutMs, remaining),
        )
      }
    }
    await Promise.all(
      Array.from(
        { length: Math.min(this.config.ollamaMaxConcurrency, inputs.length) },
        () => worker(),
      ),
    )
    return results
  }

  private fallback(matchedLabels: string[]): string {
    if (matchedLabels.length > 0) {
      return `${matchedLabels.join(', ')} 조건과 잘 맞는 메뉴예요.`
    }
    return '다양하게 즐길 수 있는 오늘의 메뉴로 골랐어요.'
  }
}
