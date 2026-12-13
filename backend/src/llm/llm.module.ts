import { Module } from '@nestjs/common'
import {
  BackendConfigService,
  LlmProviderMode,
} from '../database/backend-config.service'
import { DisabledLlmProvider } from './disabled-llm.provider'
import { LLM_PROVIDER } from './llm.provider'
import { LlmService } from './llm.service'
import { OllamaLlmProvider } from './ollama-llm.provider'

@Module({
  providers: [
    LlmService,
    {
      provide: LLM_PROVIDER,
      inject: [BackendConfigService],
      useFactory: (config: BackendConfigService) =>
        config.llmProvider === LlmProviderMode.OLLAMA
          ? new OllamaLlmProvider(config)
          : new DisabledLlmProvider(),
    },
  ],
  exports: [LlmService],
})
export class LlmModule {}
