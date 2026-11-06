import { Injectable } from '@nestjs/common'
import type { AuthRepository } from './auth.repository'
import {
  ActorType,
  type AccessTokenRecord,
  type AuthenticatedActor,
  type ExternalIdentity,
} from './auth.types'
import { randomUUID } from 'node:crypto'

@Injectable()
export class InMemoryAuthRepository implements AuthRepository {
  private readonly records = new Map<string, AccessTokenRecord>()
  private readonly externalActors = new Map<string, AuthenticatedActor>()

  async save(record: AccessTokenRecord): Promise<void> {
    this.records.set(record.accessTokenHash, structuredClone(record))
  }

  async findByAccessTokenHash(
    accessTokenHash: string,
  ): Promise<AccessTokenRecord | null> {
    const record = this.records.get(accessTokenHash)
    return record ? structuredClone(record) : null
  }

  async deleteAccessTokenHash(accessTokenHash: string): Promise<void> {
    this.records.delete(accessTokenHash)
  }

  async cleanupExpiredTokens(now: Date): Promise<number> {
    let deleted = 0
    for (const [accessTokenHash, record] of this.records.entries()) {
      if (new Date(record.expiresAt).getTime() < now.getTime()) {
        this.records.delete(accessTokenHash)
        deleted += 1
      }
    }
    return deleted
  }

  async findOrCreateExternalActor(
    identity: ExternalIdentity,
  ): Promise<AuthenticatedActor> {
    const key = `${identity.authProvider}:${identity.authSubject}`
    const existing = this.externalActors.get(key)
    if (existing) {
      return structuredClone(existing)
    }
    const actor = {
      actorId: randomUUID(),
      actorType: ActorType.REGISTERED,
    }
    this.externalActors.set(key, actor)
    return structuredClone(actor)
  }
}
