import type { ExternalIdentity } from './auth.types'

export const EXTERNAL_AUTH_PROVIDER = Symbol('EXTERNAL_AUTH_PROVIDER')

export interface ExternalAuthProvider {
  verify(accessToken: string): Promise<ExternalIdentity | null>
}
