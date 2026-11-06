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
    OllamaLlmProvider,
    {
      provide: LLM_PROVIDER,
      inject: [BackendConfigService, OllamaLlmProvider],
      useFactory: (
        config: BackendConfigService,
        ollama: OllamaLlmProvider,
      ) =>
        config.llmProvider === LlmProviderMode.OLLAMA
          ? ollama
          : new DisabledLlmProvider(),
    },
  ],
  exports: [LlmService],
})
export class LlmModule {}
