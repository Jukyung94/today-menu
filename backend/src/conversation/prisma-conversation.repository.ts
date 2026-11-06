import { Injectable } from '@nestjs/common'
import { PrismaService } from '../database/prisma.service'
import type { Prisma } from '../generated/prisma/client'
import {
  RecommendationSessionStatus,
} from '../generated/prisma/enums'
import type { RecommendationResult } from '../recommendation/recommendation.types'
import { PrismaRecommendationRepository } from '../recommendation/prisma-recommendation.repository'
import type { ConversationRepository } from './conversation.repository'
import {
  ConversationStatus,
  type RecommendationSession,
  type SessionAnswer,
} from './conversation.types'

@Injectable()
export class PrismaConversationRepository implements ConversationRepository {
  private readonly recommendationMapper: PrismaRecommendationRepository

  constructor(private readonly prisma: PrismaService) {
    this.recommendationMapper = new PrismaRecommendationRepository(prisma)
  }

  async create(session: RecommendationSession): Promise<void> {
    await this.prisma.client.recommendationSession.create({
      data: {
        id: session.id,
        actorId: session.actorId,
        mode: session.mode,
        status: RecommendationSessionStatus.IN_PROGRESS,
        version: session.version,
        locale: session.locale ?? 'ko-KR',
        context: session.context as unknown as Prisma.InputJsonValue,
        createdAt: new Date(session.createdAt),
        expiresAt: new Date(session.expiresAt),
      },
    })
  }

  async findById(
    sessionId: string,
  ): Promise<RecommendationSession | null> {
    const session = await this.prisma.client.recommendationSession.findUnique({
      where: { id: sessionId },
      include: {
        answers: { orderBy: { createdAt: 'asc' } },
        results: {
          orderBy: { rank: 'asc' },
          include: { food: true },
        },
      },
    })
    if (!session) {
      return null
    }

    return {
      id: session.id,
      actorId: session.actorId,
      mode: session.mode as RecommendationSession['mode'],
      locale: session.locale,
      status: session.status as ConversationStatus,
      version: session.version,
      context:
        session.context as unknown as RecommendationSession['context'],
      answers: session.answers.map((answer) => ({
        questionKey: answer.questionKey,
        selectedValues:
          answer.selectedValues as RecommendationSession['answers'][number]['selectedValues'],
        answeredAt: answer.createdAt.toISOString(),
      })),
      ...(session.results.length === 0
        ? {}
        : {
            recommendations: session.results.map((result) => ({
              resultId: result.id,
              rank: result.rank,
              food: {
                id: result.food.id,
                name: result.food.name,
                category: result.food.category,
                ...(result.food.imageUrl
                  ? { imageUrl: result.food.imageUrl }
                  : {}),
              },
              reason: result.reason,
              matchedTags:
                result.matchedTags as NonNullable<
                  RecommendationSession['recommendations']
                >[number]['matchedTags'],
              ...(result.estimatedPrice === null
                ? {}
                : { estimatedPrice: result.estimatedPrice }),
              matchScore: result.matchScore.toNumber(),
            })),
          }),
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      ...(session.completedAt
        ? { completedAt: session.completedAt.toISOString() }
        : {}),
    }
  }

  async commitAnswer(
    session: RecommendationSession,
    expectedVersion: number,
    answer: SessionAnswer,
  ): Promise<boolean> {
    return this.prisma.withTransaction(async () => {
      const transaction = this.prisma.client
      const updated = await transaction.recommendationSession.updateMany({
        where: {
          id: session.id,
          actorId: session.actorId,
          status: RecommendationSessionStatus.IN_PROGRESS,
          version: expectedVersion,
        },
        data: {
          version: session.version,
          context: session.context as unknown as Prisma.InputJsonValue,
        },
      })
      if (updated.count !== 1) {
        return false
      }

      await transaction.sessionAnswer.create({
        data: {
          sessionId: session.id,
          questionKey: answer.questionKey,
          selectedValues: answer.selectedValues as Prisma.InputJsonValue,
          sessionVersion: session.version,
          createdAt: new Date(answer.answeredAt),
        },
      })
      return true
    })
  }

  async complete(
    session: RecommendationSession,
    results: RecommendationResult[],
    afterPersist?: () => Promise<void>,
  ): Promise<boolean> {
    return this.prisma.withTransaction(
      async () => {
        const transaction = this.prisma.client
        const current =
          await transaction.recommendationSession.findFirst({
            where: {
              id: session.id,
              actorId: session.actorId,
              status: RecommendationSessionStatus.IN_PROGRESS,
              version: session.version,
            },
            select: { id: true },
          })
        if (!current) {
          return false
        }

        await transaction.recommendationResult.createMany({
          data: results.map((result) =>
            this.recommendationMapper.toCreateInput(result),
          ),
        })
        const completed =
          await transaction.recommendationSession.updateMany({
            where: {
              id: session.id,
              actorId: session.actorId,
              status: RecommendationSessionStatus.IN_PROGRESS,
              version: session.version,
            },
            data: {
              status: RecommendationSessionStatus.COMPLETED,
              completedAt: new Date(session.completedAt!),
              rulesetVersion: results[0]?.rulesetVersion,
            },
          })
        if (completed.count !== 1) {
          throw new Error('SESSION_COMPLETION_CONFLICT')
        }
        await afterPersist?.()
        return true
      },
      { isolationLevel: 'Serializable' },
    )
  }

  async commitAnswerAndComplete(
    session: RecommendationSession,
    expectedVersion: number,
    answer: SessionAnswer,
    results: RecommendationResult[],
    afterPersist?: () => Promise<void>,
  ): Promise<boolean> {
    return this.prisma.withTransaction(
      async () => {
        const transaction = this.prisma.client
        const updated =
          await transaction.recommendationSession.updateMany({
            where: {
              id: session.id,
              actorId: session.actorId,
              status: RecommendationSessionStatus.IN_PROGRESS,
              version: expectedVersion,
            },
            data: {
              version: session.version,
              context:
                session.context as unknown as Prisma.InputJsonValue,
            },
          })
        if (updated.count !== 1) {
          return false
        }

        await transaction.sessionAnswer.create({
          data: {
            sessionId: session.id,
            questionKey: answer.questionKey,
            selectedValues:
              answer.selectedValues as Prisma.InputJsonValue,
            sessionVersion: session.version,
            createdAt: new Date(answer.answeredAt),
          },
        })
        await transaction.recommendationResult.createMany({
          data: results.map((result) =>
            this.recommendationMapper.toCreateInput(result),
          ),
        })
        const completed =
          await transaction.recommendationSession.updateMany({
            where: {
              id: session.id,
              actorId: session.actorId,
              status: RecommendationSessionStatus.IN_PROGRESS,
              version: session.version,
            },
            data: {
              status: RecommendationSessionStatus.COMPLETED,
              completedAt: new Date(session.completedAt!),
              rulesetVersion: results[0].rulesetVersion,
            },
          })
        if (completed.count !== 1) {
          throw new Error('SESSION_COMPLETION_CONFLICT')
        }
        await afterPersist?.()
        return true
      },
      { isolationLevel: 'Serializable' },
    )
  }

  async createAndComplete(
    session: RecommendationSession,
    results: RecommendationResult[],
    afterPersist?: () => Promise<void>,
  ): Promise<boolean> {
    return this.prisma.withTransaction(
      async () => {
        const transaction = this.prisma.client
        await transaction.recommendationSession.create({
          data: {
            id: session.id,
            actorId: session.actorId,
            mode: session.mode,
            status: RecommendationSessionStatus.IN_PROGRESS,
            version: session.version,
            locale: session.locale ?? 'ko-KR',
            context: session.context as unknown as Prisma.InputJsonValue,
            createdAt: new Date(session.createdAt),
            expiresAt: new Date(session.expiresAt),
          },
        })
        await transaction.recommendationResult.createMany({
          data: results.map((result) =>
            this.recommendationMapper.toCreateInput(result),
          ),
        })
        const completed = await transaction.recommendationSession.updateMany({
          where: {
            id: session.id,
            actorId: session.actorId,
            status: RecommendationSessionStatus.IN_PROGRESS,
            version: session.version,
          },
          data: {
            status: RecommendationSessionStatus.COMPLETED,
            completedAt: new Date(session.completedAt!),
            rulesetVersion: results[0]?.rulesetVersion,
          },
        })
        if (completed.count !== 1) {
          throw new Error('SESSION_COMPLETION_CONFLICT')
        }
        await afterPersist?.()
        return true
      },
      { isolationLevel: 'Serializable' },
    )
  }
}
