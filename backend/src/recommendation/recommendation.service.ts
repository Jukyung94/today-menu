import { Inject, Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { LlmService } from '../llm/llm.service'
import {
  RECOMMENDATION_REPOSITORY,
  type RecommendationRepository,
} from './recommendation.repository'
import type {
  Food,
  RecommendationContext,
  RecommendationItem,
  RecommendationPlan,
  RecommendationResult,
} from './recommendation.types'

const LABELS: Record<string, string> = {
  KOREAN: '한식',
  CHINESE: '중식',
  WESTERN: '양식',
  JAPANESE: '일식',
  RICE_BOWL: '밥',
  NOODLE: '면',
  SOUP_STEW: '국물',
  SALAD: '가벼운 메뉴',
  SPICY: '매콤한 맛',
  MILD: '담백한 맛',
  FRESH: '시원한 맛',
  SOLO: '혼자 먹기',
  HEARTY: '든든한 식사',
  QUICK: '빠른 식사',
  GROUP: '여럿이 함께',
}
export const RULESET_VERSION = 'rules-v1'

interface ScoredFood {
  food: Food
  score: number
  matchedKeys: string[]
}

@Injectable()
export class RecommendationService {
  constructor(
    @Inject(RECOMMENDATION_REPOSITORY)
    private readonly repository: RecommendationRepository,
    private readonly llmService: LlmService,
  ) {}

  async recommend(input: {
    actorId: string
    sessionId: string
    context: RecommendationContext
  }): Promise<RecommendationPlan> {
    const foods = await this.repository.listFoods()
    const scored = foods
      .map((food) => this.score(food, input.context))
      .sort(
        (left, right) =>
          right.score - left.score || left.food.name.localeCompare(right.food.name),
      )
      .slice(0, 3)

    const createdAt = new Date().toISOString()
    const persisted: RecommendationResult[] = []
    const items: RecommendationItem[] = []
    const reasonInputs = scored.map((candidate) => ({
      food: candidate.food,
      context: input.context,
      matchedLabels: candidate.matchedKeys.map((key) => LABELS[key] ?? key),
    }))
    const reasons = await this.llmService.createReasonsWithFallback(reasonInputs)

    for (const [index, candidate] of scored.entries()) {
      const matchedTags = candidate.matchedKeys.map((key) => ({
        key,
        label: LABELS[key] ?? key,
      }))
      const reason = reasons[index]
      const resultId = randomUUID()
      const rank = index + 1
      const matchScore = Math.min(100, 50 + candidate.score * 5)

      persisted.push({
        id: resultId,
        actorId: input.actorId,
        sessionId: input.sessionId,
        foodId: candidate.food.id,
        rank,
        reason,
        matchedTags,
        matchScore,
        ...(candidate.food.estimatedPrice === undefined
          ? {}
          : { estimatedPrice: candidate.food.estimatedPrice }),
        contextSnapshot: structuredClone(input.context),
        foodSnapshot: structuredClone(candidate.food),
        scoreBreakdown: {
          rulesetVersion: RULESET_VERSION,
          rules: candidate.matchedKeys.map((key) => ({
            key,
            rawScore: 1,
            weight: this.ruleWeight(key, input.context),
            contribution: this.ruleWeight(key, input.context),
          })),
          excludedBy: [],
        },
        rulesetVersion: RULESET_VERSION,
        createdAt,
      })
      items.push({
        resultId,
        rank,
        food: {
          id: candidate.food.id,
          name: candidate.food.name,
          category: candidate.food.category,
          ...(candidate.food.imageUrl
            ? { imageUrl: candidate.food.imageUrl }
            : {}),
        },
        reason,
        matchedTags,
        ...(candidate.food.estimatedPrice === undefined
          ? {}
          : { estimatedPrice: candidate.food.estimatedPrice }),
        matchScore,
      })
    }

    return { items, records: persisted }
  }

  async findOwnedResult(resultId: string, actorId: string) {
    const result = await this.repository.findResultById(resultId)
    return result?.actorId === actorId ? result : null
  }

  async findFoodById(foodId: string): Promise<Food | null> {
    return this.repository.findFoodById(foodId)
  }

  private score(food: Food, context: RecommendationContext): ScoredFood {
    const matchedKeys: string[] = []
    let score = 0

    if (context.category && context.category !== 'ANY' && food.category === context.category) {
      score += 3
      matchedKeys.push(context.category)
    }
    if (context.mealForm && context.mealForm !== 'ANY' && food.mealForm === context.mealForm) {
      score += 3
      matchedKeys.push(context.mealForm)
    }
    for (const taste of context.tastes ?? []) {
      if (taste !== 'ANY' && food.tastes.includes(taste)) {
        score += 2
        matchedKeys.push(taste)
      }
    }
    if (
      context.situation &&
      context.situation !== 'ANY' &&
      food.situations.includes(context.situation)
    ) {
      score += 2
      matchedKeys.push(context.situation)
    }
    if (
      context.budgetMax !== undefined &&
      food.estimatedPrice !== undefined &&
      food.estimatedPrice <= context.budgetMax
    ) {
      score += 1
    }
    const excludedFeatures = Array.isArray(context.constraints)
      ? context.constraints
      : (context.constraints?.excludedFeatures ?? [])
    if (
      excludedFeatures.some((constraint) =>
        food.attributes.includes(constraint),
      )
    ) {
      score -= 4
    }

    return { food, score, matchedKeys: [...new Set(matchedKeys)] }
  }

  private ruleWeight(
    key: string,
    context: RecommendationContext,
  ): number {
    if (key === context.category || key === context.mealForm) {
      return 3
    }
    return 2
  }
}
