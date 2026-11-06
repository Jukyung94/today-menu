export type IdempotencyScopeType = 'ACTOR' | 'ANONYMOUS'

export interface IdempotencyRequest {
  actorId?: string
  scopeType: IdempotencyScopeType
  scopeHash: string
  idempotencyKeyHash: string
  httpMethod: string
  requestPath: string
  requestHash: string
  leaseToken: string
  lockedUntil: Date
  expiresAt: Date
}

export interface CompletedIdempotencyResponse {
  statusCode: number
  body: unknown
  headers: Record<string, string>
}

export type IdempotencyReservation =
  | { state: 'ACQUIRED'; recordId: string; leaseToken: string }
  | { state: 'IN_PROGRESS' }
  | { state: 'HASH_CONFLICT' }
  | ({ state: 'REPLAY' } & CompletedIdempotencyResponse)

export const IDEMPOTENCY_REPOSITORY = Symbol('IDEMPOTENCY_REPOSITORY')

export interface IdempotencyRepository {
  reserve(request: IdempotencyRequest, now: Date): Promise<IdempotencyReservation>
  complete(
    recordId: string,
    leaseToken: string,
    response: CompletedIdempotencyResponse,
  ): Promise<boolean>
  abandon(recordId: string, leaseToken: string): Promise<void>
  cleanupExpired(now: Date): Promise<number>
}
