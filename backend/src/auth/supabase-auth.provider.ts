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
    const { data, error } =
      await this.supabase.client.auth.getClaims(accessToken)
    if (error || !data?.claims) {
      return null
    }

    const { iss, exp, sub } = data.claims
    if (
      iss !== this.issuer ||
      typeof exp !== 'number' ||
      exp <= Math.floor(Date.now() / 1000) ||
      typeof sub !== 'string' ||
      !sub
    ) {
      return null
    }

    return {
      authProvider: 'SUPABASE' as const,
      authSubject: sub,
    }
  }
}
