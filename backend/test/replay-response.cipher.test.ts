import { ReplayResponseCipher } from '../src/idempotency/replay-response.cipher'
describe('Auth replay encryption', () => {
  it('stores no plaintext token and survives restart with the same secret', () => {
    const body = { accessToken: 'fixture-bearer-token', actor: { id: 'fixture-actor' } }
    const sealed = new ReplayResponseCipher('stable-secret').seal(body)
    expect(JSON.stringify(sealed)).not.toContain(body.accessToken)
    expect(new ReplayResponseCipher('stable-secret').open(sealed)).toEqual(body)
  })
  it('rejects decryption with a different secret', () => {
    const sealed = new ReplayResponseCipher('first-secret').seal({ accessToken: 'fixture-token' })
    expect(() => new ReplayResponseCipher('different-secret').open(sealed)).toThrow()
  })
  it('leaves ordinary response snapshots unchanged', () => {
    const cipher = new ReplayResponseCipher('stable-secret')
    const body = { mealLogId: 'fixture-meal-log', rating: 5 }
    expect(cipher.open(cipher.seal(body))).toEqual(body)
  })
})
