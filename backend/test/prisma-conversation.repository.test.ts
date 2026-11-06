import type { PrismaService } from '../src/database/prisma.service'
import { PrismaConversationRepository } from '../src/conversation/prisma-conversation.repository'
import { ConversationStatus } from '../src/conversation/conversation.types'
import { RecommendationMode } from '../src/recommendation/recommendation.types'

describe('PrismaConversationRepository', () => {
  const session = {
    id: '30000000-0000-4000-8000-000000000001',
    actorId: '20000000-0000-4000-8000-000000000001',
    mode: RecommendationMode.GUIDED,
    status: ConversationStatus.IN_PROGRESS,
    version: 2,
    context: { contextVersion: 2, category: 'KOREAN' },
    answers: [],
    createdAt: '2026-07-28T00:00:00.000Z',
    expiresAt: '2026-07-28T00:30:00.000Z',
  }

  it('atomically conditions answer writes on actor, status, and version', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 })
    const create = jest.fn().mockResolvedValue({})
    const transaction = {
      recommendationSession: { updateMany },
      sessionAnswer: { create },
    }
    const prisma = {
      client: transaction,
      withTransaction: jest.fn(async (operation) => operation()),
    } as unknown as PrismaService
    const repository = new PrismaConversationRepository(prisma)
    const answer = {
      questionKey: 'category',
      selectedValues: ['KOREAN'],
      answeredAt: '2026-07-28T00:01:00.000Z',
    }

    await expect(
      repository.commitAnswer(session, 1, answer),
    ).resolves.toBe(true)
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: session.id,
          actorId: session.actorId,
          status: 'IN_PROGRESS',
          version: 1,
        },
        data: expect.objectContaining({ version: 2 }),
      }),
    )
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        sessionId: session.id,
        questionKey: 'category',
        sessionVersion: 2,
      }),
    })
  })

  it('commits the final answer, all results, and completion in one transaction', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 1 })
    const updateMany = jest.fn().mockResolvedValue({ count: 1 })
    const createAnswer = jest.fn().mockResolvedValue({})
    const transaction = {
      recommendationSession: { updateMany },
      recommendationResult: { createMany },
      sessionAnswer: { create: createAnswer },
    }
    const prisma = {
      client: transaction,
      withTransaction: jest.fn(async (operation) => operation()),
    } as unknown as PrismaService
    const repository = new PrismaConversationRepository(prisma)
    const completedSession = {
      ...session,
      status: ConversationStatus.COMPLETED,
      completedAt: '2026-07-28T00:05:00.000Z',
    }
    const result = {
      id: '40000000-0000-4000-8000-000000000001',
      actorId: session.actorId,
      sessionId: session.id,
      foodId: '00000000-0000-4000-8000-000000000001',
      rank: 1,
      reason: '한식 조건과 잘 맞는 메뉴예요.',
      matchedTags: [{ key: 'KOREAN', label: '한식' }],
      matchScore: 80,
      estimatedPrice: 10000,
      contextSnapshot: session.context,
      foodSnapshot: {
        id: '00000000-0000-4000-8000-000000000001',
        name: '비빔밥',
        category: 'KOREAN',
        mealForm: 'RICE_BOWL',
        tastes: ['SAVORY'],
        situations: ['SOLO'],
        attributes: [],
        estimatedPrice: 10000,
      },
      scoreBreakdown: {
        rulesetVersion: 'rules-v1',
        rules: [],
        excludedBy: [],
      },
      rulesetVersion: 'rules-v1',
      createdAt: '2026-07-28T00:05:00.000Z',
    }

    await expect(
      repository.commitAnswerAndComplete(
        completedSession,
        1,
        {
          questionKey: 'situation',
          selectedValues: ['SOLO'],
          answeredAt: '2026-07-28T00:04:00.000Z',
        },
        [result],
      ),
    ).resolves.toBe(true)
    expect(createAnswer).toHaveBeenCalledWith({
      data: expect.objectContaining({
        sessionVersion: completedSession.version,
      }),
    })
    expect(createMany).toHaveBeenCalledTimes(1)
    expect(updateMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          actorId: session.actorId,
          status: 'IN_PROGRESS',
          version: session.version,
        }),
        data: expect.objectContaining({
          status: 'COMPLETED',
          rulesetVersion: 'rules-v1',
        }),
      }),
    )
    expect(createMany.mock.invocationCallOrder[0]).toBeLessThan(
      updateMany.mock.invocationCallOrder[1],
    )
  })
})
