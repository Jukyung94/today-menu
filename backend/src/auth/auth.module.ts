import { Module } from '@nestjs/common'
import { AuthController } from './auth.controller'
import { AUTH_REPOSITORY } from './auth.repository'
import { AuthService } from './auth.service'
import { AuthMaintenanceService } from './auth-maintenance.service'
import { AccessTokenHasher } from './access-token-hasher.service'
import { BackendConfigService, AuthProviderMode, PersistenceAdapter } from '../database/backend-config.service'
import { PrismaService } from '../database/prisma.service'
import { SupabaseServerClientService } from '../supabase/supabase-server-client.service'
import { DisabledExternalAuthProvider } from './disabled-external-auth.provider'
import { EXTERNAL_AUTH_PROVIDER } from './external-auth.provider'
import { InMemoryAuthRepository } from './in-memory-auth.repository'
import { PrismaAuthRepository } from './prisma-auth.repository'
import { SupabaseAuthProvider } from './supabase-auth.provider'

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthMaintenanceService,
    AccessTokenHasher,
    {
      provide: AUTH_REPOSITORY,
      inject: [BackendConfigService, PrismaService],
      useFactory: (
        config: BackendConfigService,
        prisma: PrismaService,
      ) =>
        config.persistenceAdapter === PersistenceAdapter.DATABASE
          ? new PrismaAuthRepository(prisma)
          : new InMemoryAuthRepository(),
    },
    {
      provide: EXTERNAL_AUTH_PROVIDER,
      inject: [BackendConfigService, SupabaseServerClientService],
      useFactory: (
        config: BackendConfigService,
        supabase: SupabaseServerClientService,
      ) =>
        config.authProvider === AuthProviderMode.GUEST_AND_SUPABASE
          ? new SupabaseAuthProvider(supabase, config)
          : new DisabledExternalAuthProvider(),
    },
  ],
  exports: [AuthService],
})
export class AuthModule {}
