import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import type {
  CompletedIdempotencyResponse,
  IdempotencyRepository,
  IdempotencyRequest,
  IdempotencyReservation,
} from './idempotency.repository'

interface StoredRecord extends IdempotencyRequest {
  id: string
  status: 'IN_PROGRESS' | 'COMPLETED'
  response?: CompletedIdempotencyResponse
}

@Injectable()
export class InMemoryIdempotencyRepository implements IdempotencyRepository {
  private readonly records = new Map<string, StoredRecord>()

  async reserve(
    request: IdempotencyRequest,
    now: Date,
  ): Promise<IdempotencyReservation> {
    const key = this.keyFor(request)
    const existing = this.records.get(key)
    if (!existing || existing.expiresAt <= now) {
      const record: StoredRecord = {
        ...structuredClone(request),
        id: randomUUID(),
        status: 'IN_PROGRESS',
      }
      this.records.set(key, record)
      return {
        state: 'ACQUIRED',
        recordId: record.id,
        leaseToken: record.leaseToken,
      }
    }
    if (existing.requestHash !== request.requestHash) {
      return { state: 'HASH_CONFLICT' }
    }
    if (existing.status === 'COMPLETED' && existing.response) {
      return { state: 'REPLAY', ...structuredClone(existing.response) }
    }
    if (existing.lockedUntil > now) {
      return { state: 'IN_PROGRESS' }
    }

    existing.leaseToken = request.leaseToken
    existing.lockedUntil = request.lockedUntil
    return {
      state: 'ACQUIRED',
      recordId: existing.id,
      leaseToken: existing.leaseToken,
    }
  }

  async complete(
    recordId: string,
    leaseToken: string,
    response: CompletedIdempotencyResponse,
  ): Promise<boolean> {
    const record = [...this.records.values()].find(
      (candidate) => candidate.id === recordId,
    )
    if (
      !record ||
      record.status !== 'IN_PROGRESS' ||
      record.leaseToken !== leaseToken
    ) {
      return false
    }
    record.status = 'COMPLETED'
    record.response = structuredClone(response)
    record.leaseToken = ''
    record.lockedUntil = new Date(0)
    return true
  }

  async abandon(recordId: string, leaseToken: string): Promise<void> {
    for (const [key, record] of this.records.entries()) {
      if (
        record.id === recordId &&
        record.status === 'IN_PROGRESS' &&
        record.leaseToken === leaseToken
      ) {
        this.records.delete(key)
      }
    }
  }

  async cleanupExpired(now: Date): Promise<number> {
    let deleted = 0
    for (const [key, record] of this.records.entries()) {
      if (record.expiresAt < now) {
        this.records.delete(key)
        deleted += 1
      }
    }
    return deleted
  }

  private keyFor(request: IdempotencyRequest): string {
    return [
      request.scopeType,
      request.scopeHash,
      request.httpMethod,
      request.requestPath,
      request.idempotencyKeyHash,
    ].join(':')
  }
}
