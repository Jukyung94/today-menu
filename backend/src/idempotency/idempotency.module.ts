import { Global, Module } from '@nestjs/common'
import { BackendConfigService, PersistenceAdapter } from '../database/backend-config.service'
import { PrismaService } from '../database/prisma.service'
import { InMemoryIdempotencyRepository } from './in-memory-idempotency.repository'
import { IDEMPOTENCY_REPOSITORY } from './idempotency.repository'
import { IdempotencyService } from './idempotency.service'
import { PrismaIdempotencyRepository } from './prisma-idempotency.repository'

@Global()
@Module({
  providers: [
    IdempotencyService,
    {
      provide: IDEMPOTENCY_REPOSITORY,
      inject: [BackendConfigService, PrismaService],
      useFactory: (
        config: BackendConfigService,
        prisma: PrismaService,
      ) =>
        config.persistenceAdapter === PersistenceAdapter.DATABASE
          ? new PrismaIdempotencyRepository(prisma, config.idempotencyScopeSecret)
          : new InMemoryIdempotencyRepository(),
    },
  ],
  exports: [IdempotencyService],
})
export class IdempotencyModule {}
