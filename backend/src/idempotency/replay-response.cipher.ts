import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

interface EncryptedReplay {
  __todayMenuEncryptedReplay: {
    version: 1
    nonce: string
    tag: string
    ciphertext: string
  }
}

/** Auth replay must not reintroduce plaintext bearer tokens into PostgreSQL. */
export class ReplayResponseCipher {
  private readonly key: Buffer
  constructor(secret: string) {
    this.key = createHash('sha256').update('today-menu:auth-replay:v1\0').update(secret).digest()
  }
  seal(body: unknown): unknown {
    if (!body || typeof body !== 'object' || !('accessToken' in body)) return body
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce)
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(body), 'utf8'), cipher.final()])
    return {
      __todayMenuEncryptedReplay: {
        version: 1, nonce: nonce.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64'),
      },
    } satisfies EncryptedReplay
  }
  open(body: unknown): unknown {
    if (!body || typeof body !== 'object' || !('__todayMenuEncryptedReplay' in body)) return body
    const envelope = (body as EncryptedReplay).__todayMenuEncryptedReplay
    if (envelope.version !== 1) throw new Error('Unsupported encrypted replay version')
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(envelope.nonce, 'base64'))
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'))
    return JSON.parse(Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final(),
    ]).toString('utf8')) as unknown
  }
}
