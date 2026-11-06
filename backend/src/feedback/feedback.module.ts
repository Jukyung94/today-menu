import { Module } from '@nestjs/common'
import { RecommendationModule } from '../recommendation/recommendation.module'
import { FeedbackController } from './feedback.controller'
import { FEEDBACK_REPOSITORY } from './feedback.repository'
import { FeedbackService } from './feedback.service'
import { InMemoryFeedbackRepository } from './in-memory-feedback.repository'
import { BackendConfigService, PersistenceAdapter } from '../database/backend-config.service'
import { PrismaService } from '../database/prisma.service'
import { PrismaFeedbackRepository } from './prisma-feedback.repository'

@Module({
  imports: [RecommendationModule],
  controllers: [FeedbackController],
  providers: [
    FeedbackService,
    {
      provide: FEEDBACK_REPOSITORY,
      inject: [BackendConfigService, PrismaService],
      useFactory: (
        config: BackendConfigService,
        prisma: PrismaService,
      ) =>
        config.persistenceAdapter === PersistenceAdapter.DATABASE
          ? new PrismaFeedbackRepository(prisma)
          : new InMemoryFeedbackRepository(),
    },
  ],
})
export class FeedbackModule {}
