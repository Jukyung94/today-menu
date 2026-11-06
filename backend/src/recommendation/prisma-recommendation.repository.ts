import { Injectable } from '@nestjs/common'
import { PrismaService } from '../database/prisma.service'
import type { Prisma } from '../generated/prisma/client'
import { FoodAttributeDimension } from '../generated/prisma/enums'
import type { RecommendationRepository } from './recommendation.repository'
import type {
  Food,
  RecommendationContext,
  RecommendationResult,
} from './recommendation.types'

@Injectable()
export class PrismaRecommendationRepository
  implements RecommendationRepository
{
  constructor(private readonly prisma: PrismaService) {}

  async listFoods(): Promise<Food[]> {
    const foods = await this.prisma.client.food.findMany({
      where: { isActive: true },
      include: { attributes: true },
      orderBy: { name: 'asc' },
    })

    return foods.map((food) => {
      const values = (dimension: FoodAttributeDimension) =>
        food.attributes
          .filter((attribute) => attribute.dimension === dimension)
          .map((attribute) => attribute.value)
      return {
        id: food.id,
        name: food.name,
        category: food.category,
        mealForm: values(FoodAttributeDimension.MEAL_FORM)[0] ?? 'UNKNOWN',
        tastes: values(FoodAttributeDimension.TASTE),
        situations: values(FoodAttributeDimension.SITUATION),
        attributes: values(FoodAttributeDimension.FEATURE),
        ...(food.estimatedPrice === null
          ? {}
          : { estimatedPrice: food.estimatedPrice }),
        ...(food.imageUrl ? { imageUrl: food.imageUrl } : {}),
      }
    })
  }

  async findFoodById(foodId: string): Promise<Food | null> {
    const foods = await this.listFoods()
    return foods.find((food) => food.id === foodId) ?? null
  }

  async saveResults(results: RecommendationResult[]): Promise<void> {
    if (results.length === 0) {
      return
    }
    await this.prisma.client.recommendationResult.createMany({
      data: results.map((result) => this.toCreateInput(result)),
    })
  }

  async findResultById(
    resultId: string,
  ): Promise<RecommendationResult | null> {
    const result = await this.prisma.client.recommendationResult.findUnique({
      where: { id: resultId },
      include: {
        session: { select: { actorId: true } },
      },
    })
    if (!result) {
      return null
    }

    return {
      id: result.id,
      actorId: result.session.actorId,
      sessionId: result.sessionId,
      foodId: result.foodId,
      rank: result.rank,
      reason: result.reason,
      matchedTags: result.matchedTags as RecommendationResult['matchedTags'],
      matchScore: result.matchScore.toNumber(),
      ...(result.estimatedPrice === null
        ? {}
        : { estimatedPrice: result.estimatedPrice }),
      contextSnapshot:
        result.contextSnapshot as unknown as RecommendationContext,
      foodSnapshot: result.foodSnapshot as unknown as Food,
      scoreBreakdown:
        result.scoreBreakdown as unknown as RecommendationResult['scoreBreakdown'],
      rulesetVersion: result.rulesetVersion,
      createdAt: result.createdAt.toISOString(),
    }
  }

  toCreateInput(result: RecommendationResult) {
    return {
      id: result.id,
      sessionId: result.sessionId,
      foodId: result.foodId,
      rank: result.rank,
      reason: result.reason,
      matchedTags: result.matchedTags as Prisma.InputJsonValue,
      estimatedPrice: result.estimatedPrice,
      matchScore: result.matchScore,
      scoreBreakdown: result.scoreBreakdown as Prisma.InputJsonValue,
      contextSnapshot:
        result.contextSnapshot as unknown as Prisma.InputJsonValue,
      foodSnapshot: result.foodSnapshot as unknown as Prisma.InputJsonValue,
      rulesetVersion: result.rulesetVersion,
      createdAt: new Date(result.createdAt),
    }
  }
}
