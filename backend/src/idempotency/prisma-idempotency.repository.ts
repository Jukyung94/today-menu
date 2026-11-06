import { Injectable } from '@nestjs/common'
import { Prisma } from '../generated/prisma/client'
import { PrismaService } from '../database/prisma.service'
import { ReplayResponseCipher } from './replay-response.cipher'
import type {
  CompletedIdempotencyResponse,
  IdempotencyRepository,
  IdempotencyRequest,
  IdempotencyReservation,
} from './idempotency.repository'

interface DatabaseRecord {
  id: string
  requestHash: string
  status: 'IN_PROGRESS' | 'COMPLETED'
  responseStatus: number | null
  responseBody: unknown
  responseHeaders: unknown
  lockedUntil: Date | null
}

@Injectable()
export class PrismaIdempotencyRepository implements IdempotencyRepository {
  private readonly cipher: ReplayResponseCipher
  constructor(private readonly prisma: PrismaService, replaySecret: string) {
    this.cipher = new ReplayResponseCipher(replaySecret)
  }

  async reserve(
    request: IdempotencyRequest,
    now: Date,
  ): Promise<IdempotencyReservation> {
    // Do not let an expired row retain its unique key until the hourly batch.
    await this.prisma.client.$executeRaw(
      Prisma.sql`
        DELETE FROM "idempotency_records"
        WHERE "scope_type" = ${request.scopeType}::"idempotency_scope_type"
          AND "scope_hash" = ${request.scopeHash}
          AND "http_method" = ${request.httpMethod}
          AND "request_path" = ${request.requestPath}
          AND "idempotency_key_hash" = ${request.idempotencyKeyHash}
          AND "expires_at" <= ${now}
      `,
    )

    const inserted = await this.prisma.client.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`
        INSERT INTO "idempotency_records" (
          "actor_id", "scope_type", "scope_hash", "idempotency_key_hash",
          "http_method", "request_path", "request_hash", "status",
          "lease_token", "locked_until", "expires_at"
        ) VALUES (
          CAST(${request.actorId ?? null} AS uuid),
          ${request.scopeType}::"idempotency_scope_type",
          ${request.scopeHash},
          ${request.idempotencyKeyHash},
          ${request.httpMethod},
          ${request.requestPath},
          ${request.requestHash},
          'IN_PROGRESS'::"idempotency_status",
          CAST(${request.leaseToken} AS uuid),
          ${request.lockedUntil},
          ${request.expiresAt}
        )
        ON CONFLICT (
          "scope_type", "scope_hash", "http_method", "request_path",
          "idempotency_key_hash"
        ) DO NOTHING
        RETURNING "id"
      `,
    )
    if (inserted[0]) {
      return {
        state: 'ACQUIRED',
        recordId: inserted[0].id,
        leaseToken: request.leaseToken,
      }
    }

    const existing = await this.findExisting(request)
    if (!existing) {
      // A concurrent cleanup deleted the conflicting row after INSERT. A
      // caller retry can acquire it; do not recurse unboundedly here.
      return { state: 'IN_PROGRESS' }
    }
    if (existing.requestHash !== request.requestHash) {
      return { state: 'HASH_CONFLICT' }
    }
    if (existing.status === 'COMPLETED') {
      return {
        state: 'REPLAY',
        statusCode: existing.responseStatus!,
        body: this.cipher.open(existing.responseBody),
        headers: normalizeHeaders(existing.responseHeaders),
      }
    }
    if (existing.lockedUntil && existing.lockedUntil > now) {
      return { state: 'IN_PROGRESS' }
    }

    const takenOver = await this.prisma.client.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`
        UPDATE "idempotency_records"
        SET
          "lease_token" = CAST(${request.leaseToken} AS uuid),
          "locked_until" = ${request.lockedUntil},
          "updated_at" = CURRENT_TIMESTAMP
        WHERE "id" = CAST(${existing.id} AS uuid)
          AND "request_hash" = ${request.requestHash}
          AND "status" = 'IN_PROGRESS'::"idempotency_status"
          AND "locked_until" <= ${now}
        RETURNING "id"
      `,
    )
    if (takenOver[0]) {
      return {
        state: 'ACQUIRED',
        recordId: takenOver[0].id,
        leaseToken: request.leaseToken,
      }
    }

    const latest = await this.findExisting(request)
    if (latest?.status === 'COMPLETED') {
      return {
        state: 'REPLAY',
        statusCode: latest.responseStatus!,
        body: this.cipher.open(latest.responseBody),
        headers: normalizeHeaders(latest.responseHeaders),
      }
    }
    return { state: 'IN_PROGRESS' }
  }

  async complete(
    recordId: string,
    leaseToken: string,
    response: CompletedIdempotencyResponse,
  ): Promise<boolean> {
    const updated = await this.prisma.client.$executeRaw(
      Prisma.sql`
        UPDATE "idempotency_records"
        SET
          "status" = 'COMPLETED'::"idempotency_status",
          "response_status" = ${response.statusCode},
          "response_body" = CAST(${JSON.stringify(this.cipher.seal(response.body ?? null))} AS jsonb),
          "response_headers" = CAST(${JSON.stringify(response.headers)} AS jsonb),
          "lease_token" = NULL,
          "locked_until" = NULL,
          "completed_at" = CURRENT_TIMESTAMP,
          "updated_at" = CURRENT_TIMESTAMP
        WHERE "id" = CAST(${recordId} AS uuid)
          AND "lease_token" = CAST(${leaseToken} AS uuid)
          AND "status" = 'IN_PROGRESS'::"idempotency_status"
      `,
    )
    return updated === 1
  }

  async abandon(recordId: string, leaseToken: string): Promise<void> {
    await this.prisma.client.$executeRaw(
      Prisma.sql`
        DELETE FROM "idempotency_records"
        WHERE "id" = CAST(${recordId} AS uuid)
          AND "lease_token" = CAST(${leaseToken} AS uuid)
          AND "status" = 'IN_PROGRESS'::"idempotency_status"
      `,
    )
  }

  async cleanupExpired(now: Date): Promise<number> {
    return this.prisma.client.$executeRaw(
      Prisma.sql`
        DELETE FROM "idempotency_records"
        WHERE "expires_at" < ${now}
      `,
    )
  }

  private async findExisting(
    request: IdempotencyRequest,
  ): Promise<DatabaseRecord | null> {
    const rows = await this.prisma.client.$queryRaw<DatabaseRecord[]>(
      Prisma.sql`
        SELECT
          "id" AS "id",
          "request_hash" AS "requestHash",
          "status"::text AS "status",
          "response_status" AS "responseStatus",
          "response_body" AS "responseBody",
          "response_headers" AS "responseHeaders",
          "locked_until" AS "lockedUntil"
        FROM "idempotency_records"
        WHERE "scope_type" = ${request.scopeType}::"idempotency_scope_type"
          AND "scope_hash" = ${request.scopeHash}
          AND "http_method" = ${request.httpMethod}
          AND "request_path" = ${request.requestPath}
          AND "idempotency_key_hash" = ${request.idempotencyKeyHash}
        LIMIT 1
      `,
    )
    return rows[0] ?? null
  }
}

function normalizeHeaders(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {}
  }
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, headerValue]) =>
      typeof headerValue === 'string' ? [[key, headerValue]] : [],
    ),
  )
}
