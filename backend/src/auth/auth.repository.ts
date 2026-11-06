import type {
  AccessTokenRecord,
  AuthenticatedActor,
  ExternalIdentity,
} from './auth.types'

export const AUTH_REPOSITORY = Symbol('AUTH_REPOSITORY')

export interface AuthRepository {
  save(record: AccessTokenRecord): Promise<void>
  findByAccessTokenHash(accessTokenHash: string): Promise<AccessTokenRecord | null>
  deleteAccessTokenHash(accessTokenHash: string): Promise<void>
  cleanupExpiredTokens(now: Date): Promise<number>
  findOrCreateExternalActor(
    identity: ExternalIdentity,
  ): Promise<AuthenticatedActor>
}
