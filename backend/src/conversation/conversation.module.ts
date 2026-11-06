import { Module } from '@nestjs/common'
import { PreferenceModule } from '../preference/preference.module'
import { IdempotencyModule } from '../idempotency/idempotency.module'
import { RecommendationModule } from '../recommendation/recommendation.module'
import { ConversationController } from './conversation.controller'
import { CONVERSATION_REPOSITORY } from './conversation.repository'
import { ConversationService } from './conversation.service'
import { InMemoryConversationRepository } from './in-memory-conversation.repository'
import { BackendConfigService, PersistenceAdapter } from '../database/backend-config.service'
import { PrismaService } from '../database/prisma.service'
import { RECOMMENDATION_REPOSITORY, type RecommendationRepository } from '../recommendation/recommendation.repository'
import { PrismaConversationRepository } from './prisma-conversation.repository'

@Module({
  imports: [PreferenceModule, RecommendationModule, IdempotencyModule],
  controllers: [ConversationController],
  providers: [
    ConversationService,
    {
      provide: CONVERSATION_REPOSITORY,
      inject: [
        BackendConfigService,
        PrismaService,
        RECOMMENDATION_REPOSITORY,
      ],
      useFactory: (
        config: BackendConfigService,
        prisma: PrismaService,
        recommendationRepository: RecommendationRepository,
      ) =>
        config.persistenceAdapter === PersistenceAdapter.DATABASE
          ? new PrismaConversationRepository(prisma)
          : new InMemoryConversationRepository(recommendationRepository),
    },
  ],
  exports: [ConversationService, CONVERSATION_REPOSITORY],
})
export class ConversationModule {}
