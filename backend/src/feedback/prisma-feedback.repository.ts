import { Injectable } from '@nestjs/common'
import { PrismaService } from '../database/prisma.service'
import type { FeedbackRepository } from './feedback.repository'
import type { RecommendationFeedback } from './feedback.types'

@Injectable()
export class PrismaFeedbackRepository implements FeedbackRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(feedback: RecommendationFeedback): Promise<void> {
    await this.prisma.client.recommendationFeedback.create({
      data: {
        id: feedback.id,
        actorId: feedback.actorId,
        sessionId: feedback.sessionId,
        recommendationResultId: feedback.resultId,
        actionType: feedback.actionType,
        rating: feedback.rating,
        createdAt: new Date(feedback.createdAt),
      },
    })
  }
}
