import type { PrismaService } from '../src/database/prisma.service'
import { ActorType } from '../src/auth/auth.types'
import { PrismaAuthRepository } from '../src/auth/prisma-auth.repository'

const actorId = 'c1424019-7fc2-4398-8589-42ddc478e1c8'
const tokenHash = 'a'.repeat(64)

function sqlValues(value: unknown): unknown[] {
  return (value as { values?: unknown[] }).values ?? []
}

describe('PrismaAuthRepository', () => {
  it('persists only the guest token hash with its actor and expiry', async () => {
    const create = jest.fn().mockResolvedValue({})
    const execute = jest.fn().mockResolvedValue(1)
    const withTransaction = jest.fn(async (operation: () => Promise<void>) =>
      operation(),
    )
    const prisma = {
      client: { actor: { create }, $executeRaw: execute },
      withTransaction,
    } as unknown as PrismaService
    const repository = new PrismaAuthRepository(prisma)

    await repository.save({
      actorId,
      actorType: ActorType.GUEST,
      accessTokenHash: tokenHash,
      expiresAt: '2026-12-05T00:00:00.000Z',
    })

    expect(withTransaction).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledWith({
      data: { id: actorId, kind: 'GUEST' },
    })
    expect(sqlValues(execute.mock.calls[0][0])).toEqual(
      expect.arrayContaining([actorId, tokenHash]),
    )
  })

  it('looks up only active guest tokens and records successful use', async () => {
    const execute = jest.fn().mockResolvedValue(1)
    const query = jest.fn().mockResolvedValue([
      {
        actorId,
        actorType: 'GUEST',
        expiresAt: new Date('2026-12-05T00:00:00.000Z'),
      },
    ])
    const prisma = {
      client: { $executeRaw: execute, $queryRaw: query },
    } as unknown as PrismaService
    const repository = new PrismaAuthRepository(prisma)

    await expect(repository.findByAccessTokenHash(tokenHash)).resolves.toEqual({
      actorId,
      actorType: ActorType.GUEST,
      accessTokenHash: tokenHash,
      expiresAt: '2026-12-05T00:00:00.000Z',
    })
    expect(sqlValues(query.mock.calls[0][0])).toContain(tokenHash)
    expect(sqlValues(execute.mock.calls[0][0])).toContain(tokenHash)
  })
})
