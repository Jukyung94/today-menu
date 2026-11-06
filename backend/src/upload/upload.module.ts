import { Module } from '@nestjs/common'
import { InMemoryUploadRepository } from './in-memory-upload.repository'
import { InMemoryObjectStorageProvider } from './in-memory-object-storage.provider'
import { OBJECT_STORAGE_PROVIDER } from './object-storage.provider'
import { UploadController } from './upload.controller'
import { UPLOAD_REPOSITORY } from './upload.repository'
import { UploadService } from './upload.service'
import { BackendConfigService, PersistenceAdapter, StorageProviderMode } from '../database/backend-config.service'
import { PrismaService } from '../database/prisma.service'
import { SupabaseServerClientService } from '../supabase/supabase-server-client.service'
import { PrismaUploadRepository } from './prisma-upload.repository'
import { SupabaseObjectStorageProvider } from './supabase-object-storage.provider'

@Module({
  controllers: [UploadController],
  providers: [
    UploadService,
    {
      provide: UPLOAD_REPOSITORY,
      inject: [BackendConfigService, PrismaService],
      useFactory: (
        config: BackendConfigService,
        prisma: PrismaService,
      ) =>
        config.persistenceAdapter === PersistenceAdapter.DATABASE
          ? new PrismaUploadRepository(prisma)
          : new InMemoryUploadRepository(),
    },
    {
      provide: OBJECT_STORAGE_PROVIDER,
      inject: [BackendConfigService, SupabaseServerClientService],
      useFactory: (
        config: BackendConfigService,
        supabase: SupabaseServerClientService,
      ) =>
        config.storageProvider === StorageProviderMode.SUPABASE
          ? new SupabaseObjectStorageProvider(supabase, config)
          : new InMemoryObjectStorageProvider(),
    },
  ],
  exports: [UploadService],
})
export class UploadModule {}
