import type { BackendConfigService } from '../src/database/backend-config.service'
import { LlmService } from '../src/llm/llm.service'
import type { LlmProvider } from '../src/llm/llm.provider'

describe('LlmService', () => {
  const input = {
    food: {
      id: 'food-id',
      name: '제육덮밥',
      category: 'KOREAN',
      mealForm: 'RICE_BOWL',
      tastes: ['SPICY'],
      situations: ['HEARTY'],
      attributes: [],
    },
    context: { contextVersion: 1 },
    matchedLabels: ['한식'],
  }

  it('falls back for an unavailable or empty provider response', async () => {
    const provider: LlmProvider = { createReason: jest.fn().mockResolvedValue(null) }
    const service = new LlmService(provider, config())

    await expect(service.createReasonWithFallback(input)).resolves.toBe(
      '한식 조건과 잘 맞는 메뉴예요.',
    )
  })

  it('uses one bounded total budget for multiple candidate reasons', async () => {
    const provider: LlmProvider = {
      createReason: jest
        .fn()
        .mockResolvedValueOnce('첫 번째 이유예요.')
        .mockResolvedValueOnce(null),
    }
    const service = new LlmService(provider, config())

    await expect(
      service.createReasonsWithFallback([input, input]),
    ).resolves.toEqual(['첫 번째 이유예요.', '한식 조건과 잘 맞는 메뉴예요.'])
    expect(provider.createReason).toHaveBeenCalledWith(
      expect.objectContaining({ timeoutMs: expect.any(Number) }),
    )
  })

  function config(): BackendConfigService {
    return {
      llmProvider: 'OLLAMA',
      ollamaTotalBudgetMs: 5_000,
      ollamaTimeoutMs: 2_000,
      ollamaMaxConcurrency: 1,
    } as BackendConfigService
  }
})
