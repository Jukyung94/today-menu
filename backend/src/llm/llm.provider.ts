import type { Food, RecommendationContext } from '../recommendation/recommendation.types'

export const LLM_PROVIDER = Symbol('LLM_PROVIDER')

export interface LlmReasonInput {
  food: Food
  context: RecommendationContext
  matchedLabels: string[]
  timeoutMs?: number
}

export interface LlmProvider {
  createReason(input: {
    food: Food
    context: RecommendationContext
    matchedLabels: string[]
    timeoutMs?: number
  }): Promise<string | null>
  createReasons?(inputs: LlmReasonInput[], timeoutMs?: number): Promise<Array<string | null>>
}
