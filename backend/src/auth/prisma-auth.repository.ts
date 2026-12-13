import { Injectable, UnauthorizedException } from '@nestjs/common'
import { Prisma } from '../generated/prisma/client'
import { ActorKind } from '../generated/prisma/enums'
import { PrismaService } from '../database/prisma.service'
import {
  ActorType,
  type AccessTokenRecord,
  type AuthenticatedActor,
  type ExternalIdentity,
} from './auth.types'
import type { AuthRepository } from './auth.repository'

@Injectable()
export class PrismaAuthRepository implements AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(record: AccessTokenRecord): Promise<void> {
    await this.prisma.withTransaction(async () => {
      await this.prisma.client.actor.create({
        data: {
          id: record.actorId,
          kind: ActorKind.GUEST,
        },
      })
      await this.prisma.client.$executeRaw(
        Prisma.sql`
          INSERT INTO "guest_access_tokens" (
            "actor_id", "token_hash", "hash_algorithm", "expires_at"
          ) VALUES (
            CAST(${record.actorId} AS uuid),
            ${record.accessTokenHash},
            'SHA256'::"guest_token_hash_algorithm",
            ${new Date(record.expiresAt)}
          )
        `,
      )
    })
  }

  async findByAccessTokenHash(
    accessTokenHash: string,
  ): Promise<AccessTokenRecord | null> {
    const rows = await this.prisma.client.$queryRaw<
      Array<{ actorId: string; actorType: string; expiresAt: Date }>
    >(Prisma.sql`
      SELECT
        token."actor_id" AS "actorId",
        actor."kind"::text AS "actorType",
        token."expires_at" AS "expiresAt"
      FROM "guest_access_tokens" AS token
      INNER JOIN "actors" AS actor ON actor."id" = token."actor_id"
      WHERE token."token_hash" = ${accessTokenHash}
        AND token."revoked_at" IS NULL
        AND token."expires_at" > CURRENT_TIMESTAMP
        AND actor."deleted_at" IS NULL
        AND actor."kind" = 'GUEST'::"actor_kind"
      LIMIT 1
    `)
    const record = rows[0]
    if (!record) {
      return null
    }
    await this.prisma.client.$executeRaw(
      Prisma.sql`
        UPDATE "guest_access_tokens"
        SET "last_used_at" = CURRENT_TIMESTAMP
        WHERE "token_hash" = ${accessTokenHash}
          AND "revoked_at" IS NULL
          AND "expires_at" > CURRENT_TIMESTAMP
      `,
    )
    return {
      actorId: record.actorId,
      actorType: record.actorType as ActorType,
      accessTokenHash,
      expiresAt: record.expiresAt.toISOString(),
    }
  }

  async deleteAccessTokenHash(accessTokenHash: string): Promise<void> {
    await this.prisma.client.$executeRaw(
      Prisma.sql`
        UPDATE "guest_access_tokens"
        SET "revoked_at" = CURRENT_TIMESTAMP
        WHERE "token_hash" = ${accessTokenHash}
          AND "revoked_at" IS NULL
      `,
    )
  }

  async cleanupExpiredTokens(now: Date): Promise<number> {
    return this.prisma.client.$executeRaw(
      Prisma.sql`
        DELETE FROM "guest_access_tokens"
        WHERE "expires_at" < ${now}
          OR (
            "revoked_at" IS NOT NULL
            AND "revoked_at" < ${new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)}
          )
      `,
    )
  }

  async findOrCreateExternalActor(
    identity: ExternalIdentity,
  ): Promise<AuthenticatedActor> {
    const actor = await this.prisma.client.actor.upsert({
      where: {
        authProvider_authSubject: {
          authProvider: identity.authProvider,
          authSubject: identity.authSubject,
        },
      },
      update: {
        kind: ActorKind.REGISTERED,
        lastSeenAt: new Date(),
      },
      create: {
        kind: ActorKind.REGISTERED,
        authProvider: identity.authProvider,
        authSubject: identity.authSubject,
      },
      select: { id: true, deletedAt: true },
    })
    if (actor.deletedAt) {
      throw new UnauthorizedException({
        code: 'INVALID_ACCESS_TOKEN',
        message: 'The access token is invalid or expired.',
      })
    }
    return { actorId: actor.id, actorType: ActorType.REGISTERED }
  }
}
