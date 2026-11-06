import { InMemoryIdempotencyRepository } from '../src/idempotency/in-memory-idempotency.repository'
import type { IdempotencyRequest } from '../src/idempotency/idempotency.repository'

const initialTime = new Date('2026-11-05T00:00:00.000Z')

function request(overrides: Partial<IdempotencyRequest> = {}): IdempotencyRequest {
  return {
    actorId: '5e355a39-2c38-4f2e-b2fa-6d3c46300f1a',
    scopeType: 'ACTOR',
    scopeHash: 'a'.repeat(64),
    idempotencyKeyHash: 'b'.repeat(64),
    httpMethod: 'POST',
    requestPath: '/api/v1/meal-logs',
    requestHash: 'c'.repeat(64),
    leaseToken: '0d3938fc-5362-4258-9e1b-c4d4a2a3a7d1',
    lockedUntil: new Date(initialTime.getTime() + 30_000),
    expiresAt: new Date(initialTime.getTime() + 86_400_000),
    ...overrides,
  }
}

describe('InMemoryIdempotencyRepository', () => {
  it('replays only a completed request with the same fingerprint', async () => {
    const repository = new InMemoryIdempotencyRepository()
    const first = await repository.reserve(request(), initialTime)

    expect(first.state).toBe('ACQUIRED')
    if (first.state !== 'ACQUIRED') {
      throw new Error('Expected an acquired idempotency lease.')
    }

    await expect(
      repository.reserve(request({ leaseToken: crypto.randomUUID() }), initialTime),
    ).resolves.toEqual({ state: 'IN_PROGRESS' })

    await expect(
      repository.complete(first.recordId, first.leaseToken, {
        statusCode: 201,
        body: { mealLogId: '2f73f1dc-8b6f-4dd7-8d80-ec462b68561a' },
        headers: { location: '/api/v1/meal-logs/2f73f1dc-8b6f-4dd7-8d80-ec462b68561a' },
      }),
    ).resolves.toBe(true)

    await expect(
      repository.reserve(request({ leaseToken: crypto.randomUUID() }), initialTime),
    ).resolves.toEqual({
      state: 'REPLAY',
      statusCode: 201,
      body: { mealLogId: '2f73f1dc-8b6f-4dd7-8d80-ec462b68561a' },
      headers: { location: '/api/v1/meal-logs/2f73f1dc-8b6f-4dd7-8d80-ec462b68561a' },
    })

    await expect(
      repository.reserve(
        request({
          requestHash: 'd'.repeat(64),
          leaseToken: crypto.randomUUID(),
        }),
        initialTime,
      ),
    ).resolves.toEqual({ state: 'HASH_CONFLICT' })
  })

  it('takes over an expired lease and rejects the previous lease completion', async () => {
    const repository = new InMemoryIdempotencyRepository()
    const first = await repository.reserve(request(), initialTime)
    if (first.state !== 'ACQUIRED') {
      throw new Error('Expected an acquired idempotency lease.')
    }

    const second = await repository.reserve(
      request({
        leaseToken: '247eb523-0c1c-4d20-9f5d-9a58b6ec665e',
        lockedUntil: new Date(initialTime.getTime() + 61_000),
      }),
      new Date(initialTime.getTime() + 31_000),
    )
    expect(second).toMatchObject({
      state: 'ACQUIRED',
      leaseToken: '247eb523-0c1c-4d20-9f5d-9a58b6ec665e',
    })

    await expect(
      repository.complete(first.recordId, first.leaseToken, {
        statusCode: 201,
        body: {},
        headers: {},
      }),
    ).resolves.toBe(false)
  })
})
