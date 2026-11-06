import { Injectable } from '@nestjs/common'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { BackendConfigService } from '../database/backend-config.service'

@Injectable()
export class SupabaseServerClientService {
  private readonly serverClient?: SupabaseClient

  constructor(private readonly config: BackendConfigService) {
    if (config.supabaseUrl && config.supabaseSecretKey) {
      this.serverClient = createClient(
        config.supabaseUrl,
        config.supabaseSecretKey,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        },
      )
    }
  }

  get client(): SupabaseClient {
    if (!this.serverClient) {
      throw new Error(
        'Supabase server client is unavailable. Configure SUPABASE_URL and SUPABASE_SECRET_KEY.',
      )
    }
    return this.serverClient
  }
}
