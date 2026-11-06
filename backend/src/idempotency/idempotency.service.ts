import {
  Inject,
  Injectable,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { BackendConfigService, PersistenceAdapter } from '../database/backend-config.service'
import {
  IDEMPOTENCY_REPOSITORY,
  type CompletedIdempotencyResponse,
  type IdempotencyRepository,
  type IdempotencyReservation,
  type IdempotencyScopeType,
} from './idempotency.repository'

const COMPLETED_TTL_MS = 24 * 60 * 60 * 1000
const LEASE_DURATION_MS = 30 * 1000
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000

export interface IdempotencyScope {
  actorId?: string
  scopeType: IdempotencyScopeType
  scopeHash: string
}

export interface ReserveIdempotencyInput extends IdempotencyScope {
  idempotencyKeyHash: string
  httpMethod: string
  requestPath: string
  requestHash: string
}

interface ManagedReservation {
  recordId: string
  leaseToken: string
  completed: boolean
}

@Injectable()
export class IdempotencyService
  implements OnModuleInit, OnApplicationShutdown
{
  private cleanupTimer?: NodeJS.Timeout
  private readonly managedReservationStorage =
    new AsyncLocalStorage<ManagedReservation>()

  constructor(
    private readonly config: BackendConfigService,
    @Inject(IDEMPOTENCY_REPOSITORY)
    private readonly repository: IdempotencyRepository,
  ) {}

  async reserve(input: ReserveIdempotencyInput): Promise<IdempotencyReservation> {
    const now = new Date()
    return this.repository.reserve(
      {
        ...input,
        leaseToken: randomUUID(),
        lockedUntil: new Date(now.getTime() + LEASE_DURATION_MS),
        expiresAt: new Date(now.getTime() + COMPLETED_TTL_MS),
      },
      now,
    )
  }

  async complete(
    recordId: string,
    leaseToken: string,
    response: CompletedIdempotencyResponse,
  ): Promise<boolean> {
    return this.repository.complete(recordId, leaseToken, response)
  }

  async abandon(recordId: string, leaseToken: string): Promise<void> {
    await this.repository.abandon(recordId, leaseToken)
  }

  async runWithManagedReservation<T>(
    reservation: Extract<IdempotencyReservation, { state: 'ACQUIRED' }>,
    operation: () => Promise<T>,
  ): Promise<T> {
    return this.managedReservationStorage.run(
      {
        recordId: reservation.recordId,
        leaseToken: reservation.leaseToken,
        completed: false,
      },
      operation,
    )
  }

  hasManagedReservation(): boolean {
    return this.managedReservationStorage.getStore() !== undefined
  }

  isManagedReservationCompleted(): boolean {
    return this.managedReservationStorage.getStore()?.completed === true
  }

  async completeManagedReservation(
    response: CompletedIdempotencyResponse,
  ): Promise<boolean> {
    const reservation = this.managedReservationStorage.getStore()
    if (!reservation || reservation.completed) {
      return false
    }
    const completed = await this.repository.complete(
      reservation.recordId,
      reservation.leaseToken,
      response,
    )
    if (completed) {
      reservation.completed = true
    }
    return completed
  }

  async abandonManagedReservation(): Promise<void> {
    const reservation = this.managedReservationStorage.getStore()
    if (reservation && !reservation.completed) {
      await this.repository.abandon(reservation.recordId, reservation.leaseToken)
    }
  }

  onModuleInit(): void {
    if (this.config.persistenceAdapter !== PersistenceAdapter.DATABASE) {
      return
    }
    this.cleanupTimer = setInterval(() => {
      void this.repository.cleanupExpired(new Date())
    }, CLEANUP_INTERVAL_MS)
    this.cleanupTimer.unref()
  }

  onApplicationShutdown(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer)
    }
  }
}
