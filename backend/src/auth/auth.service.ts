import { Inject, Injectable, UnauthorizedException } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { AUTH_REPOSITORY, type AuthRepository } from './auth.repository'
import { ActorType, type AuthenticatedActor } from './auth.types'
import { AccessTokenHasher } from './access-token-hasher.service'
import {
  EXTERNAL_AUTH_PROVIDER,
  type ExternalAuthProvider,
} from './external-auth.provider'

const GUEST_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000

@Injectable()
export class AuthService {
  constructor(
    @Inject(AUTH_REPOSITORY)
    private readonly repository: AuthRepository,
    private readonly tokenHasher: AccessTokenHasher,
    @Inject(EXTERNAL_AUTH_PROVIDER)
    private readonly externalAuthProvider: ExternalAuthProvider,
  ) {}

  async createGuest(): Promise<{
    accessToken: string
    tokenType: 'BEARER'
    expiresAt: string
    actor: { id: string; type: ActorType }
  }> {
    const actorId = randomUUID()
    const accessToken = randomUUID()
    const expiresAt = new Date(Date.now() + GUEST_TOKEN_TTL_MS).toISOString()

    await this.repository.save({
      actorId,
      actorType: ActorType.GUEST,
      accessTokenHash: this.tokenHasher.hash(accessToken),
      expiresAt,
    })

    return {
      accessToken,
      tokenType: 'BEARER',
      expiresAt,
      actor: { id: actorId, type: ActorType.GUEST },
    }
  }

  async authenticate(accessToken: string): Promise<AuthenticatedActor> {
    const accessTokenHash = this.tokenHasher.hash(accessToken)
    const record =
      await this.repository.findByAccessTokenHash(accessTokenHash)
    if (record) {
      if (new Date(record.expiresAt).getTime() > Date.now()) {
        return { actorId: record.actorId, actorType: record.actorType }
      }
      await this.repository.deleteAccessTokenHash(accessTokenHash)
    }

    const identity = await this.externalAuthProvider.verify(accessToken)
    if (identity) {
      return this.repository.findOrCreateExternalActor(identity)
    }

    throw new UnauthorizedException({
      code: 'INVALID_ACCESS_TOKEN',
      message: 'The access token is invalid or expired.',
    })
  }
}
