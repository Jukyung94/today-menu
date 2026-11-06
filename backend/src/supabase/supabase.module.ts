import { Global, Module } from '@nestjs/common'
import { SupabaseServerClientService } from './supabase-server-client.service'

@Global()
@Module({
  providers: [SupabaseServerClientService],
  exports: [SupabaseServerClientService],
})
export class SupabaseModule {}
