import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { BackendConfigService } from '../src/database/backend-config.service'
import { OllamaLlmProvider } from '../src/llm/ollama-llm.provider'

describe('OllamaLlmProvider', () => {
  let server: Server
  let baseUrl: string
  let responseHandler: (body: string, response: import('node:http').ServerResponse) => void

  beforeEach(async () => {
    responseHandler = (_body, response) => {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ message: { content: '한식 조건과 잘 맞아요.' } }))
    }
    server = createServer((request, response) => {
      let body = ''
      request.on('data', (chunk) => {
        body += String(chunk)
      })
      request.on('end', () => responseHandler(body, response))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address() as AddressInfo
    baseUrl = `http://127.0.0.1:${address.port}`
  })

  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    )
  })

  it('uses the non-streaming chat API and returns message.content only', async () => {
    let received: unknown
    responseHandler = (body, response) => {
      received = JSON.parse(body)
      response.setHeader('content-type', 'application/json')
      response.end(
        JSON.stringify({
          message: {
            content: '제육덮밥은 한식, 든든한 식사 조건과 잘 맞아요.',
            thinking: 'This must never be returned.',
          },
        }),
      )
    }

    await expect(provider().createReason(input())).resolves.toBe(
      '제육덮밥은 한식, 든든한 식사 조건과 잘 맞아요.',
    )
    expect(received).toMatchObject({
      model: 'gpt-oss:20b',
      stream: false,
      options: { temperature: 0, num_predict: 96, num_ctx: 2048 },
      keep_alive: '10m',
    })
    expect(JSON.stringify(received)).not.toContain('actorId')
    expect(JSON.stringify(received)).not.toContain('latitude')
  })

  it.each([
    ['HTTP error', (response: import('node:http').ServerResponse) => {
      response.statusCode = 404
      response.end('not found')
    }],
    ['malformed JSON', (response: import('node:http').ServerResponse) => {
      response.setHeader('content-type', 'application/json')
      response.end('{')
    }],
    ['empty content', (response: import('node:http').ServerResponse) => {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ message: { content: '   ' } }))
    }],
  ])('returns null for %s', async (_name, send) => {
    responseHandler = (_body, response) => send(response)
    await expect(provider().createReason(input())).resolves.toBeNull()
  })

  it('returns null after the configured timeout', async () => {
    responseHandler = (_body, response) => {
      setTimeout(() => response.end('{}'), 1_100).unref()
    }
    await expect(provider(1_000).createReason(input())).resolves.toBeNull()
  })

  it('generates all reasons in one structured request and preserves order', async () => {
    let received: Record<string, unknown> | undefined
    responseHandler = (body, response) => {
      received = JSON.parse(body)
      response.end(JSON.stringify({
        message: { content: JSON.stringify({ reasons: ['첫 번째 이유예요.', '두 번째 이유예요.'] }) },
      }))
    }
    await expect(provider().createReasons([input(), input()])).resolves.toEqual(['첫 번째 이유예요.', '두 번째 이유예요.'])
    expect(received?.format).toMatchObject({ type: 'object', required: ['reasons'] })
    expect(JSON.stringify(received)).not.toContain('must-not-be-sent')
    expect(JSON.stringify(received)).not.toContain('latitude')
  })

  it('falls back on a wrong-size batch instead of matching a reason to the wrong food', async () => {
    responseHandler = (_body, response) => {
      response.end(JSON.stringify({ message: { content: JSON.stringify({ reasons: ['하나뿐이에요.'] }) } }))
    }
    await expect(provider().createReasons([input(), input()])).resolves.toEqual([null, null])
  })

  it('uses fallback only for an invalid item within a correctly sized batch', async () => {
    responseHandler = (_body, response) => {
      response.end(JSON.stringify({ message: { content: JSON.stringify({ reasons: ['조건에 맞는 이유예요.', '알레르기에 안전해요.'] }) } }))
    }
    await expect(provider().createReasons([input(), input()])).resolves.toEqual(['조건에 맞는 이유예요.', null])
  })

  function provider(timeoutMs = 2_000): OllamaLlmProvider {
    return new OllamaLlmProvider({
      ollamaBaseUrl: baseUrl,
      ollamaModel: 'gpt-oss:20b',
      ollamaTimeoutMs: timeoutMs,
      ollamaMaxOutputTokens: 96,
      ollamaContextTokens: 2_048,
      ollamaMaxReasonChars: 240,
      ollamaThinkLevel: undefined,
    } as BackendConfigService)
  }

  function input() {
    return {
      food: {
        id: 'food-id',
        name: '제육덮밥',
        category: 'KOREAN',
        mealForm: 'RICE_BOWL',
        tastes: ['SPICY'],
        situations: ['HEARTY'],
        attributes: [],
      },
      context: {
        contextVersion: 1,
        location: { latitude: 37.5, longitude: 127 },
        attributes: { actorId: 'must-not-be-sent' },
      },
      matchedLabels: ['한식', '든든한 식사'],
    }
  }
})
