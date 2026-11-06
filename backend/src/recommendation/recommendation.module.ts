import { Module } from '@nestjs/common'
import { LlmModule } from '../llm/llm.module'
import { InMemoryRecommendationRepository } from './in-memory-recommendation.repository'
import { RECOMMENDATION_REPOSITORY } from './recommendation.repository'
import { RecommendationService } from './recommendation.service'
import { BackendConfigService, PersistenceAdapter } from '../database/backend-config.service'
import { PrismaService } from '../database/prisma.service'
import { PrismaRecommendationRepository } from './prisma-recommendation.repository'

@Module({
  imports: [LlmModule],
  providers: [
    RecommendationService,
    {
      provide: RECOMMENDATION_REPOSITORY,
      inject: [BackendConfigService, PrismaService],
      useFactory: (
        config: BackendConfigService,
        prisma: PrismaService,
      ) =>
        config.persistenceAdapter === PersistenceAdapter.DATABASE
          ? new PrismaRecommendationRepository(prisma)
          : new InMemoryRecommendationRepository(),
    },
  ],
  exports: [RecommendationService, RECOMMENDATION_REPOSITORY],
})
export class RecommendationModule {}
