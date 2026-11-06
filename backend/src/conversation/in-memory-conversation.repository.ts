import { Injectable } from '@nestjs/common'
import type { ConversationRepository } from './conversation.repository'
import type { RecommendationSession } from './conversation.types'
import type { SessionAnswer } from './conversation.types'
import type {
  RecommendationRepository,
} from '../recommendation/recommendation.repository'
import type { RecommendationResult } from '../recommendation/recommendation.types'

@Injectable()
export class InMemoryConversationRepository
  implements ConversationRepository
{
  private readonly sessions = new Map<string, RecommendationSession>()

  constructor(
    private readonly recommendationRepository: RecommendationRepository,
  ) {}

  async create(session: RecommendationSession): Promise<void> {
    this.sessions.set(session.id, structuredClone(session))
  }

  async findById(sessionId: string): Promise<RecommendationSession | null> {
    const session = this.sessions.get(sessionId)
    return session ? structuredClone(session) : null
  }

  async commitAnswer(
    session: RecommendationSession,
    expectedVersion: number,
    _answer: SessionAnswer,
  ): Promise<boolean> {
    const current = this.sessions.get(session.id)
    if (!current || current.version !== expectedVersion) {
      return false
    }
    this.sessions.set(session.id, structuredClone(session))
    return true
  }

  async complete(
    session: RecommendationSession,
    results: RecommendationResult[],
    afterPersist?: () => Promise<void>,
  ): Promise<boolean> {
    const current = this.sessions.get(session.id)
    if (
      !current ||
      current.actorId !== session.actorId ||
      current.status !== 'IN_PROGRESS' ||
      current.version !== session.version
    ) {
      return false
    }
    await this.recommendationRepository.saveResults(results)
    this.sessions.set(session.id, structuredClone(session))
    await afterPersist?.()
    return true
  }

  async commitAnswerAndComplete(
    session: RecommendationSession,
    expectedVersion: number,
    _answer: SessionAnswer,
    results: RecommendationResult[],
    afterPersist?: () => Promise<void>,
  ): Promise<boolean> {
    const current = this.sessions.get(session.id)
    if (
      !current ||
      current.actorId !== session.actorId ||
      current.status !== 'IN_PROGRESS' ||
      current.version !== expectedVersion
    ) {
      return false
    }
    await this.recommendationRepository.saveResults(results)
    this.sessions.set(session.id, structuredClone(session))
    await afterPersist?.()
    return true
  }

  async createAndComplete(
    session: RecommendationSession,
    results: RecommendationResult[],
    afterPersist?: () => Promise<void>,
  ): Promise<boolean> {
    if (this.sessions.has(session.id)) {
      return false
    }
    await this.recommendationRepository.saveResults(results)
    this.sessions.set(session.id, structuredClone(session))
    await afterPersist?.()
    return true
  }
}
