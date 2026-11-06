import {
  Injectable,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common'
import { AsyncLocalStorage } from 'node:async_hooks'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient, type Prisma } from '../generated/prisma/client'
import { BackendConfigService } from './backend-config.service'

@Injectable()
export class PrismaService implements OnModuleInit, OnApplicationShutdown {
  private readonly prismaClient?: PrismaClient
  private readonly transactionStorage = new AsyncLocalStorage<PrismaClient>()

  constructor(private readonly config: BackendConfigService) {
    if (config.isDatabaseEnabled) {
      const adapter = new PrismaPg({
        connectionString: config.databaseUrl!,
        connectionTimeoutMillis: 5_000,
        idleTimeoutMillis: 30_000,
        max: 10,
      })
      this.prismaClient = new PrismaClient({ adapter })
    }
  }

  get client(): PrismaClient {
    const activeTransaction = this.transactionStorage.getStore()
    if (activeTransaction) {
      return activeTransaction
    }
    if (!this.prismaClient) {
      throw new Error(
        'PrismaClient is unavailable because PERSISTENCE_ADAPTER is not DATABASE.',
      )
    }
    return this.prismaClient
  }

  /**
   * Reuses the request transaction when one exists. This lets the global
   * idempotency interceptor commit the business mutation and its replay
   * response atomically without exposing transaction clients to controllers.
   */
  async withTransaction<T>(
    operation: () => Promise<T>,
    options?: { isolationLevel?: Prisma.TransactionIsolationLevel },
  ): Promise<T> {
    if (this.transactionStorage.getStore()) {
      return operation()
    }
    if (!this.prismaClient) {
      return operation()
    }

    return this.prismaClient.$transaction(
      async (transaction) =>
        this.transactionStorage.run(
          transaction as unknown as PrismaClient,
          operation,
        ),
      options,
    )
  }

  async onModuleInit(): Promise<void> {
    if (this.prismaClient) {
      await this.prismaClient.$connect()
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.prismaClient) {
      await this.prismaClient.$disconnect()
    }
  }
}
