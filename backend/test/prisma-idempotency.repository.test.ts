import type { PrismaService } from '../src/database/prisma.service'
import { PrismaIdempotencyRepository } from '../src/idempotency/prisma-idempotency.repository'
import type { IdempotencyRequest } from '../src/idempotency/idempotency.repository'

const now = new Date('2026-11-05T00:00:00.000Z')
const request: IdempotencyRequest = {
  actorId: 'e8d749dd-2ce0-4933-9d62-13a5a48525ef',
  scopeType: 'ACTOR',
  scopeHash: 'a'.repeat(64),
  idempotencyKeyHash: 'b'.repeat(64),
  httpMethod: 'POST',
  requestPath: '/api/v1/meal-logs',
  requestHash: 'c'.repeat(64),
  leaseToken: '1bdbdf30-8467-4e54-bb70-ccf40af7cfd6',
  lockedUntil: new Date('2026-11-05T00:00:30.000Z'),
  expiresAt: new Date('2026-11-06T00:00:00.000Z'),
}

describe('PrismaIdempotencyRepository', () => {
  it('creates a lease using the unique idempotency scope key', async () => {
    const execute = jest.fn().mockResolvedValue(0)
    const query = jest.fn().mockResolvedValue([{ id: 'record-id' }])
    const prisma = {
      client: { $executeRaw: execute, $queryRaw: query },
    } as unknown as PrismaService
    const repository = new PrismaIdempotencyRepository(prisma, 'test-only-secret')

    await expect(repository.reserve(request, now)).resolves.toEqual({
      state: 'ACQUIRED',
      recordId: 'record-id',
      leaseToken: request.leaseToken,
    })
    expect(execute).toHaveBeenCalledTimes(1)
    expect(query).toHaveBeenCalledTimes(1)
  })

  it('replays a completed record and completes only the active lease', async () => {
    const execute = jest.fn().mockResolvedValue(1)
    const query = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 'record-id',
          requestHash: request.requestHash,
          status: 'COMPLETED',
          responseStatus: 201,
          responseBody: { mealLogId: '4c30d34d-bec7-4d4c-b725-c309da6fae0a' },
          responseHeaders: { location: '/api/v1/meal-logs/4c30d34d-bec7-4d4c-b725-c309da6fae0a' },
          lockedUntil: null,
        },
      ])
    const prisma = {
      client: { $executeRaw: execute, $queryRaw: query },
    } as unknown as PrismaService
    const repository = new PrismaIdempotencyRepository(prisma, 'test-only-secret')

    await expect(repository.reserve(request, now)).resolves.toEqual({
      state: 'REPLAY',
      statusCode: 201,
      body: { mealLogId: '4c30d34d-bec7-4d4c-b725-c309da6fae0a' },
      headers: { location: '/api/v1/meal-logs/4c30d34d-bec7-4d4c-b725-c309da6fae0a' },
    })
    await expect(
      repository.complete('record-id', request.leaseToken, {
        statusCode: 201,
        body: { ok: true },
        headers: {},
      }),
    ).resolves.toBe(true)
  })
})
