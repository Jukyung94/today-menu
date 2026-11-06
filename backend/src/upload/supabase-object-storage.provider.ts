import { Injectable } from '@nestjs/common'
import { BackendConfigService } from '../database/backend-config.service'
import { SupabaseServerClientService } from '../supabase/supabase-server-client.service'
import type { ObjectStorageProvider } from './object-storage.provider'

@Injectable()
export class SupabaseObjectStorageProvider
  implements ObjectStorageProvider
{
  private readonly bucket: string

  constructor(
    private readonly supabase: SupabaseServerClientService,
    config: BackendConfigService,
  ) {
    this.bucket = config.supabaseStorageBucket
  }

  async put(input: {
    key: string
    contentType: string
    bytes: Buffer
  }) {
    const { error } = await this.supabase.client.storage
      .from(this.bucket)
      .upload(input.key, input.bytes, {
        contentType: input.contentType,
        upsert: false,
      })
    if (error) {
      throw new Error(`SUPABASE_STORAGE_UPLOAD_FAILED: ${error.message}`)
    }
    return {
      storageProvider: 'SUPABASE',
      bucket: this.bucket,
      objectKey: input.key,
    }
  }
}
