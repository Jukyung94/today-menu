import {
  BadRequestException,
  CallHandler,
  ConflictException,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common'
import { createHash, createHmac } from 'node:crypto'
import type { Request, Response } from 'express'
import { from, lastValueFrom, type Observable } from 'rxjs'
import type { AuthenticatedActor } from '../auth/auth.types'
import {
  BackendConfigService,
  LlmProviderMode,
  PersistenceAdapter,
} from '../database/backend-config.service'
import { PrismaService } from '../database/prisma.service'
import {
  IdempotencyService,
  type IdempotencyScope,
} from './idempotency.service'

type ActorRequest = Request & { actor?: AuthenticatedActor }

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly prisma: PrismaService,
    private readonly config: BackendConfigService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<ActorRequest>()
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
      return next.handle()
    }

    const idempotencyKey = request.header('idempotency-key')?.trim()
    if (!idempotencyKey) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'Idempotency-Key is required for mutation requests.',
      })
    }
    if (!isValidIdempotencyKey(idempotencyKey)) {
      throw new BadRequestException({
        code: 'INVALID_IDEMPOTENCY_KEY',
        message:
          'Idempotency-Key must use 1 to 255 printable ASCII characters.',
      })
    }

    return from(this.execute(request, context, next, idempotencyKey))
  }

  private async execute(
    request: ActorRequest,
    context: ExecutionContext,
    next: CallHandler,
    idempotencyKey: string,
  ): Promise<unknown> {
    const response = context.switchToHttp().getResponse<Response>()
    const path = canonicalPath(request)
    const scope = this.scopeFor(request)
    const requestHash = requestFingerprint(request, path)

    const routeManaged = this.usesDeferredRecommendationTransaction(
      request,
      path,
    )
    const operation = () =>
      this.executeReserved(
        request,
        response,
        next,
        scope,
        path,
        requestHash,
        idempotencyKey,
        routeManaged,
      )

    // An Ollama call may take seconds, especially while a local model warms.
    // For final recommendation writes it therefore runs before the short
    // repository transaction that stores results plus the completed replay.
    if (routeManaged) {
      return operation()
    }
    return this.prisma.withTransaction(operation, {
      isolationLevel: 'Serializable',
    })
  }

  private async executeReserved(
    request: ActorRequest,
    response: Response,
    next: CallHandler,
    scope: IdempotencyScope,
    path: string,
    requestHash: string,
    idempotencyKey: string,
    routeManaged: boolean,
  ): Promise<unknown> {
    const reservation = await this.idempotency.reserve({
      ...scope,
      idempotencyKeyHash: hash(idempotencyKey),
      httpMethod: request.method.toUpperCase(),
      requestPath: path,
      requestHash,
    })
    if (reservation.state === 'HASH_CONFLICT') {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'The Idempotency-Key was already used with a different request.',
      })
    }
    if (reservation.state === 'IN_PROGRESS') {
      throw new ConflictException({
        code: 'IDEMPOTENCY_REQUEST_IN_PROGRESS',
        message: 'A request with this Idempotency-Key is still processing.',
      })
    }
    if (reservation.state === 'REPLAY') {
      response.status(reservation.statusCode)
      for (const [name, value] of Object.entries(reservation.headers)) {
        response.setHeader(name, value)
      }
      response.setHeader('Idempotency-Replayed', 'true')
      return reservation.body
    }

    const handle = async (): Promise<unknown> => {
      try {
        const body = await lastValueFrom(next.handle())
        if (routeManaged) {
          if (!this.idempotency.isManagedReservationCompleted()) {
            throw new ConflictException({
              code: 'IDEMPOTENCY_COMPLETION_MISSING',
              message: 'The recommendation transaction did not complete idempotency.',
            })
          }
          return body
        }
        const completed = await this.idempotency.complete(
          reservation.recordId,
          reservation.leaseToken,
          {
            statusCode: response.statusCode,
            body,
            headers: safeResponseHeaders(response),
          },
        )
        if (!completed) {
          throw new ConflictException({
            code: 'IDEMPOTENCY_LEASE_LOST',
            message: 'The idempotency request lease was no longer valid.',
          })
        }
        return body
      } catch (error) {
        if (routeManaged) {
          await this.idempotency.abandonManagedReservation()
        } else {
          await this.idempotency.abandon(
            reservation.recordId,
            reservation.leaseToken,
          )
        }
        throw error
      }
    }

    return routeManaged
      ? this.idempotency.runWithManagedReservation(reservation, handle)
      : handle()
  }

  private usesDeferredRecommendationTransaction(
    request: ActorRequest,
    path: string,
  ): boolean {
    if (
      this.config.persistenceAdapter !== PersistenceAdapter.DATABASE ||
      this.config.llmProvider !== LlmProviderMode.OLLAMA
    ) {
      return false
    }
    if (
      request.method === 'POST' &&
      path === '/api/v1/recommendation-sessions' &&
      request.body?.mode === 'PERSONALIZED_RANDOM'
    ) {
      return true
    }
    return (
      request.method === 'POST' &&
      /^\/api\/v1\/recommendation-sessions\/[^/]+\/answers$/.test(path) &&
      request.body?.questionKey === 'situation'
    )
  }

  private scopeFor(request: ActorRequest): IdempotencyScope {
    if (request.actor) {
      return {
        actorId: request.actor.actorId,
        scopeType: 'ACTOR',
        scopeHash: hash(`actor:v1:${request.actor.actorId}`),
      }
    }

    // Express does not trust forwarding headers by default. This deliberately
    // scopes an unauthenticated replay to the directly observed client address
    // unless the deployment explicitly configures trusted proxy handling.
    return {
      scopeType: 'ANONYMOUS',
      scopeHash: createHmac('sha256', this.config.idempotencyScopeSecret)
        .update(
          `anonymous:v1\n${request.ip ?? ''}\n${normalizedUserAgent(request)}`,
          'utf8',
        )
        .digest('hex'),
    }
  }
}

function requestFingerprint(request: Request, path: string): string {
  const body =
    request.body === undefined || request.body === null
      ? ''
      : canonicalJson(request.body)
  return hash(
    [
      'v1',
      request.method.toUpperCase(),
      path,
      canonicalQuery(request),
      body,
    ].join('\n'),
  )
}

function canonicalPath(request: Request): string {
  return new URL(request.originalUrl, 'http://today-menu.local').pathname
}

function canonicalQuery(request: Request): string {
  const query = new URL(request.originalUrl, 'http://today-menu.local').searchParams
  return [...query.entries()]
    .sort(([leftKey, leftValue], [rightKey, rightValue]) => {
      const keyOrder = leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0
      return keyOrder || (leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0)
    })
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
    )
    .join('&')
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value)
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? JSON.stringify(value) : 'null'
  }
  if (Array.isArray(value)) {
    return `[${value
      .map((item) => (item === undefined ? 'null' : canonicalJson(item)))
      .join(',')}]`
  }
  if (typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(',')}}`
  }
  return 'null'
}

function normalizedUserAgent(request: Request): string {
  return (request.header('user-agent') ?? '').trim().replace(/\s+/g, ' ')
}

function isValidIdempotencyKey(value: string): boolean {
  return /^[\x21-\x7e]{1,255}$/.test(value)
}

function safeResponseHeaders(response: Response): Record<string, string> {
  const location = response.getHeader('location')
  return typeof location === 'string' ? { location } : {}
}

function hash(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}
