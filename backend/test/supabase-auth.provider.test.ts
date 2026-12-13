import type { BackendConfigService } from '../src/database/backend-config.service'
import type { SupabaseServerClientService } from '../src/supabase/supabase-server-client.service'
import { SupabaseAuthProvider } from '../src/auth/supabase-auth.provider'

describe('SupabaseAuthProvider', () => {
  const claims = {
    iss: 'https://project.example/auth/v1',
    exp: Math.floor(Date.now() / 1000) + 300,
    sub: 'ce6a7130-9389-4ed9-9e2f-a81785a27dd0',
    aud: 'authenticated',
    role: 'authenticated',
    aal: 'aal1',
    is_anonymous: false,
  }

  function setup(result: unknown) {
    const getClaims = jest.fn().mockResolvedValue(result)
    const supabase = { auth: { auth: { getClaims } } } as unknown as SupabaseServerClientService
    const config = { supabaseUrl: 'https://project.example' } as BackendConfigService
    return { provider: new SupabaseAuthProvider(supabase, config), getClaims }
  }

  it('maps only SDK-verified permanent user claims to a Supabase subject', async () => {
    const { provider, getClaims } = setup({ data: { claims }, error: null })
    await expect(provider.verify('jwt')).resolves.toEqual({
      authProvider: 'SUPABASE', authSubject: claims.sub,
    })
    expect(getClaims).toHaveBeenCalledWith('jwt')
  })

  it.each([
    { iss: 'https://other.example/auth/v1' },
    { exp: 0 },
    { sub: 'not-a-uuid' },
    { aud: 'anon' },
    { role: 'anon' },
    { aal: 'aal0' },
    { is_anonymous: true },
  ])('rejects incorrect verified claims: %o', async (override) => {
    const { provider } = setup({ data: { claims: { ...claims, ...override } }, error: null })
    await expect(provider.verify('jwt')).resolves.toBeNull()
  })

  it('rejects SDK verification errors and network failures', async () => {
    const { provider, getClaims } = setup({ data: null, error: new Error('invalid') })
    await expect(provider.verify('bad')).resolves.toBeNull()
    getClaims.mockRejectedValueOnce(new Error('network'))
    await expect(provider.verify('bad')).resolves.toBeNull()
  })
})
