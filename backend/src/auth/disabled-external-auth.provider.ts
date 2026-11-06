import { Injectable } from '@nestjs/common'
import type { ExternalAuthProvider } from './external-auth.provider'

@Injectable()
export class DisabledExternalAuthProvider implements ExternalAuthProvider {
  async verify(): Promise<null> {
    return null
  }
}
