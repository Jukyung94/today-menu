import { Injectable } from '@nestjs/common'
import { BackendConfigService } from '../database/backend-config.service'
import { SupabaseServerClientService } from '../supabase/supabase-server-client.service'
import type { ExternalAuthProvider } from './external-auth.provider'

@Injectable()
export class SupabaseAuthProvider implements ExternalAuthProvider {
  private readonly issuer: string

  constructor(
    private readonly supabase: SupabaseServerClientService,
    config: BackendConfigService,
  ) {
    this.issuer = `${config.supabaseUrl!.replace(/\/$/, '')}/auth/v1`
  }

  async verify(accessToken: string) {
    let verified
    try {
      verified = await this.supabase.auth.auth.getClaims(accessToken)
    } catch {
      return null
    }
    const { data, error } = verified
    if (error || !data?.claims) {
      return null
    }

    const { iss, exp, sub, aud, role, aal, is_anonymous } = data.claims
    if (
      iss !== this.issuer ||
      typeof exp !== 'number' ||
      exp <= Math.floor(Date.now() / 1000) ||
      typeof sub !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sub) ||
      !(aud === 'authenticated' || (Array.isArray(aud) && aud.includes('authenticated'))) ||
      role !== 'authenticated' ||
      (aal !== 'aal1' && aal !== 'aal2') ||
      is_anonymous !== false
    ) {
      return null
    }

    return {
      authProvider: 'SUPABASE' as const,
      authSubject: sub,
    }
  }
}
