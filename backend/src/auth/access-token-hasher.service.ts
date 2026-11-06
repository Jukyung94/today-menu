import { Injectable } from '@nestjs/common'
import { createHash } from 'node:crypto'

@Injectable()
export class AccessTokenHasher {
  hash(accessToken: string): string {
    return createHash('sha256').update(accessToken, 'utf8').digest('hex')
  }
}
