import { Injectable } from '@nestjs/common'
import { randomBytes } from 'node:crypto'

export enum PersistenceAdapter {
  IN_MEMORY = 'IN_MEMORY',
  DATABASE = 'DATABASE',
}

export enum AuthProviderMode {
  GUEST_ONLY = 'GUEST_ONLY',
  GUEST_AND_SUPABASE = 'GUEST_AND_SUPABASE',
}

export enum StorageProviderMode {
  IN_MEMORY = 'IN_MEMORY',
  SUPABASE = 'SUPABASE',
}

export enum LlmProviderMode {
  DISABLED = 'DISABLED',
  OLLAMA = 'OLLAMA',
}

@Injectable()
export class BackendConfigService {
  private readonly ephemeralIdempotencyScopeSecret = randomBytes(32).toString(
    'base64url',
  )
  readonly persistenceAdapter = this.readEnum(
    'PERSISTENCE_ADAPTER',
    PersistenceAdapter,
    PersistenceAdapter.IN_MEMORY,
  )
  readonly authProvider = this.readEnum(
    'AUTH_PROVIDER',
    AuthProviderMode,
    AuthProviderMode.GUEST_ONLY,
  )
  readonly storageProvider = this.readEnum(
    'STORAGE_PROVIDER',
    StorageProviderMode,
    StorageProviderMode.IN_MEMORY,
  )
  readonly llmProvider = this.readEnum(
    'LLM_PROVIDER',
    LlmProviderMode,
    LlmProviderMode.DISABLED,
  )

  constructor() {
    if (this.persistenceAdapter === PersistenceAdapter.DATABASE) {
      this.require('DATABASE_URL')
      this.require('IDEMPOTENCY_SCOPE_SECRET')
    }
    if (this.authProvider === AuthProviderMode.GUEST_AND_SUPABASE) {
      this.require('SUPABASE_URL')
      if (!this.supabasePublishableKey && !this.supabaseSecretKey) {
        this.require('SUPABASE_PUBLISHABLE_KEY')
      }
    }
    if (this.storageProvider === StorageProviderMode.SUPABASE) {
      this.require('SUPABASE_URL')
      this.require('SUPABASE_SECRET_KEY')
      this.require('SUPABASE_STORAGE_BUCKET')
    }
    if (this.llmProvider === LlmProviderMode.OLLAMA) {
      this.validateHttpUrl('OLLAMA_BASE_URL')
      this.require('OLLAMA_MODEL')
    }
  }

  get databaseUrl(): string | undefined {
    return this.optional('DATABASE_URL')
  }

  get supabaseUrl(): string | undefined {
    return this.optional('SUPABASE_URL')
  }

  get supabaseSecretKey(): string | undefined {
    return this.optional('SUPABASE_SECRET_KEY')
  }

  get supabasePublishableKey(): string | undefined {
    return this.optional('SUPABASE_PUBLISHABLE_KEY')
  }

  get supabaseStorageBucket(): string {
    return this.optional('SUPABASE_STORAGE_BUCKET') ?? 'meal-photos'
  }

  get isDatabaseEnabled(): boolean {
    return this.persistenceAdapter === PersistenceAdapter.DATABASE
  }

  get ollamaBaseUrl(): string | undefined {
    return this.optional('OLLAMA_BASE_URL')?.replace(/\/+$/, '')
  }

  get ollamaModel(): string | undefined {
    return this.optional('OLLAMA_MODEL')
  }

  get ollamaTimeoutMs(): number {
    return this.readInteger('OLLAMA_TIMEOUT_MS', 8_000, 1_000, 25_000)
  }

  get ollamaTotalBudgetMs(): number {
    return this.readInteger('OLLAMA_TOTAL_BUDGET_MS', 8_000, 1_000, 25_000)
  }

  get ollamaMaxConcurrency(): number {
    return this.readInteger('OLLAMA_MAX_CONCURRENCY', 1, 1, 3)
  }

  get ollamaMaxOutputTokens(): number {
    return this.readInteger('OLLAMA_MAX_OUTPUT_TOKENS', 96, 16, 256)
  }

  get ollamaBatchMaxOutputTokens(): number {
    return this.readInteger('OLLAMA_BATCH_MAX_OUTPUT_TOKENS', 256, 64, 768)
  }

  get ollamaKeepAlive(): string {
    const value = this.optional('OLLAMA_KEEP_ALIVE') ?? '10m'
    if (value !== '0' && !/^[1-9]\d*(s|m|h)$/.test(value)) {
      throw new Error('OLLAMA_KEEP_ALIVE must be 0 or a duration such as 10m.')
    }
    return value
  }

  get ollamaWarmupOnStart(): boolean {
    const value = this.optional('OLLAMA_WARMUP_ON_START') ?? 'false'
    if (value !== 'true' && value !== 'false') {
      throw new Error('OLLAMA_WARMUP_ON_START must be true or false.')
    }
    return value === 'true'
  }

  get ollamaCacheTtlMs(): number {
    return this.readInteger('OLLAMA_CACHE_TTL_MS', 600_000, 0, 3_600_000)
  }

  get ollamaCacheMaxEntries(): number {
    return this.readInteger('OLLAMA_CACHE_MAX_ENTRIES', 256, 1, 2_000)
  }

  get ollamaContextTokens(): number {
    return this.readInteger('OLLAMA_CONTEXT_TOKENS', 2_048, 512, 4_096)
  }

  get ollamaMaxReasonChars(): number {
    return this.readInteger('OLLAMA_MAX_REASON_CHARS', 240, 40, 500)
  }

  get ollamaThinkLevel(): 'low' | 'medium' | 'high' | undefined {
    const value = this.optional('OLLAMA_THINK_LEVEL')
    if (!value) {
      return undefined
    }
    if (value === 'low' || value === 'medium' || value === 'high') {
      return value
    }
    throw new Error('OLLAMA_THINK_LEVEL must be one of: low, medium, high.')
  }

  /**
   * Database deployments must provide a stable secret so anonymous replay
   * scope survives restarts without retaining a client address. The
   * in-memory adapter is intentionally process-local and may use an
   * ephemeral value for tests and local MVP work.
   */
  get idempotencyScopeSecret(): string {
    return (
      this.optional('IDEMPOTENCY_SCOPE_SECRET') ??
      this.ephemeralIdempotencyScopeSecret
    )
  }

  private optional(name: string): string | undefined {
    const value = process.env[name]?.trim()
    return value ? value : undefined
  }

  private require(name: string): string {
    const value = this.optional(name)
    if (!value) {
      throw new Error(
        `${name} is required for the selected Backend adapter configuration.`,
      )
    }
    return value
  }

  private validateHttpUrl(name: string): void {
    const value = this.require(name)
    try {
      const url = new URL(value)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('unsupported protocol')
      }
    } catch {
      throw new Error(`${name} must be a valid http(s) URL.`)
    }
  }

  private readInteger(
    name: string,
    fallback: number,
    minimum: number,
    maximum: number,
  ): number {
    const raw = this.optional(name)
    if (!raw) {
      return fallback
    }
    const value = Number(raw)
    if (!Number.isInteger(value) || value < minimum || value > maximum) {
      throw new Error(`${name} must be an integer from ${minimum} to ${maximum}.`)
    }
    return value
  }

  private readEnum<T extends Record<string, string>>(
    name: string,
    values: T,
    fallback: T[keyof T],
  ): T[keyof T] {
    const raw = this.optional(name)
    if (!raw) {
      return fallback
    }
    const allowed = Object.values(values)
    if (!allowed.includes(raw)) {
      throw new Error(`${name} must be one of: ${allowed.join(', ')}.`)
    }
    return raw as T[keyof T]
  }
}
