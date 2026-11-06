import type { RecommendationSession } from './conversation.types'
import type { RecommendationResult } from '../recommendation/recommendation.types'
import type { SessionAnswer } from './conversation.types'

export const CONVERSATION_REPOSITORY = Symbol('CONVERSATION_REPOSITORY')

export interface ConversationRepository {
  create(session: RecommendationSession): Promise<void>
  findById(sessionId: string): Promise<RecommendationSession | null>
  commitAnswer(
    session: RecommendationSession,
    expectedVersion: number,
    answer: SessionAnswer,
  ): Promise<boolean>
  commitAnswerAndComplete(
    session: RecommendationSession,
    expectedVersion: number,
    answer: SessionAnswer,
    results: RecommendationResult[],
    afterPersist?: () => Promise<void>,
  ): Promise<boolean>
  complete(
    session: RecommendationSession,
    results: RecommendationResult[],
    afterPersist?: () => Promise<void>,
  ): Promise<boolean>
  createAndComplete(
    session: RecommendationSession,
    results: RecommendationResult[],
    afterPersist?: () => Promise<void>,
  ): Promise<boolean>
}
