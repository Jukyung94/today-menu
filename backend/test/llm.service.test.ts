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

  it('batches cache misses and serves repeated conditions without another model call', async () => {
    const provider: LlmProvider = {
      createReason: jest.fn(),
      createReasons: jest.fn().mockResolvedValue(['새로운 이유예요.']),
    }
    const service = new LlmService(provider, config())
    await expect(service.createReasonsWithFallback([input])).resolves.toEqual(['새로운 이유예요.'])
    await expect(service.createReasonsWithFallback([input])).resolves.toEqual(['새로운 이유예요.'])
    expect(provider.createReasons).toHaveBeenCalledTimes(1)
    expect(provider.createReason).not.toHaveBeenCalled()
  })

  it('coalesces concurrent identical generation requests', async () => {
    const provider: LlmProvider = {
      createReason: jest.fn(),
      createReasons: jest.fn().mockResolvedValue(['공유된 이유예요.']),
    }
    const service = new LlmService(provider, config())
    const responses = await Promise.all([service.createReasonsWithFallback([input]), service.createReasonsWithFallback([input])])
    expect(responses).toEqual([['공유된 이유예요.'], ['공유된 이유예요.']])
    expect(provider.createReasons).toHaveBeenCalledTimes(1)
  })

  it('does not cache failed batches or retry them sequentially', async () => {
    const provider: LlmProvider = {
      createReason: jest.fn(),
      createReasons: jest.fn().mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(['복구된 이유예요.']),
    }
    const service = new LlmService(provider, config())
    await expect(service.createReasonsWithFallback([input])).resolves.toEqual(['한식 조건과 잘 맞는 메뉴예요.'])
    await expect(service.createReasonsWithFallback([input])).resolves.toEqual(['복구된 이유예요.'])
    expect(provider.createReasons).toHaveBeenCalledTimes(2)
    expect(provider.createReason).not.toHaveBeenCalled()
  })

  it('refreshes expired cache entries and separates different conditions', async () => {
    let now = 1_000
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now)
    try {
      const provider: LlmProvider = {
        createReason: jest.fn(),
        createReasons: jest.fn().mockResolvedValue(['새 이유예요.']),
      }
      const options = { ...config(), ollamaCacheTtlMs: 100 } as BackendConfigService
      const service = new LlmService(provider, options)
      await service.createReasonsWithFallback([input])
      await service.createReasonsWithFallback([{ ...input, matchedLabels: ['다른 조건'] }])
      now += 101
      await service.createReasonsWithFallback([input])
      expect(provider.createReasons).toHaveBeenCalledTimes(3)
    } finally {
      clock.mockRestore()
    }
  })
})
