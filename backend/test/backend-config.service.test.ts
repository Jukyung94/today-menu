import {
  AuthProviderMode,
  BackendConfigService,
  LlmProviderMode,
  PersistenceAdapter,
  StorageProviderMode,
} from '../src/database/backend-config.service'

describe('BackendConfigService', () => {
  const originalEnvironment = process.env

  beforeEach(() => {
    process.env = {
      ...originalEnvironment,
      PERSISTENCE_ADAPTER: 'IN_MEMORY',
      AUTH_PROVIDER: 'GUEST_ONLY',
      STORAGE_PROVIDER: 'IN_MEMORY',
    }
    delete process.env.DATABASE_URL
    delete process.env.IDEMPOTENCY_SCOPE_SECRET
    delete process.env.SUPABASE_URL
    delete process.env.SUPABASE_SECRET_KEY
    delete process.env.SUPABASE_PUBLISHABLE_KEY
    delete process.env.LLM_PROVIDER
    delete process.env.OLLAMA_BASE_URL
    delete process.env.OLLAMA_MODEL
    delete process.env.OLLAMA_TIMEOUT_MS
    delete process.env.OLLAMA_KEEP_ALIVE
    delete process.env.OLLAMA_WARMUP_ON_START
    delete process.env.OLLAMA_CACHE_TTL_MS
  })

  afterAll(() => {
    process.env = originalEnvironment
  })

  it('keeps tests and local development on explicit in-memory adapters', () => {
    const config = new BackendConfigService()
    expect(config.persistenceAdapter).toBe(PersistenceAdapter.IN_MEMORY)
    expect(config.authProvider).toBe(AuthProviderMode.GUEST_ONLY)
    expect(config.storageProvider).toBe(StorageProviderMode.IN_MEMORY)
  })

  it('rejects DATABASE mode without DATABASE_URL', () => {
    process.env.PERSISTENCE_ADAPTER = 'DATABASE'
    expect(() => new BackendConfigService()).toThrow('DATABASE_URL')
  })

  it('requires a persistent anonymous idempotency scope secret in DATABASE mode', () => {
    process.env.PERSISTENCE_ADAPTER = 'DATABASE'
    process.env.DATABASE_URL =
      'postgresql://postgres:postgres@localhost:5432/today_menu'
    expect(() => new BackendConfigService()).toThrow(
      'IDEMPOTENCY_SCOPE_SECRET',
    )
  })

  it('accepts DATABASE mode with its required runtime secrets', () => {
    process.env.PERSISTENCE_ADAPTER = 'DATABASE'
    process.env.DATABASE_URL =
      'postgresql://postgres:postgres@localhost:5432/today_menu'
    process.env.IDEMPOTENCY_SCOPE_SECRET = 'test-only-scope-secret'
    const config = new BackendConfigService()
    expect(config.isDatabaseEnabled).toBe(true)
    expect(config.databaseUrl).toContain('postgresql://')
  })

  it('does not enable Supabase adapters without server credentials', () => {
    process.env.STORAGE_PROVIDER = 'SUPABASE'
    expect(() => new BackendConfigService()).toThrow('SUPABASE_URL')
  })

  it('uses a publishable key for Auth without requiring Storage secrets', () => {
    process.env.AUTH_PROVIDER = 'GUEST_AND_SUPABASE'
    process.env.SUPABASE_URL = 'https://project.example'
    expect(() => new BackendConfigService()).toThrow('SUPABASE_PUBLISHABLE_KEY')
    process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'
    expect(new BackendConfigService().supabasePublishableKey).toBe('sb_publishable_test')
    process.env.STORAGE_PROVIDER = 'SUPABASE'
    expect(() => new BackendConfigService()).toThrow('SUPABASE_SECRET_KEY')
  })

  it('requires an explicit model for the Ollama provider', () => {
    process.env.LLM_PROVIDER = 'OLLAMA'
    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434'
    expect(() => new BackendConfigService()).toThrow('OLLAMA_MODEL')
  })

  it('accepts bounded Ollama provider settings', () => {
    process.env.LLM_PROVIDER = 'OLLAMA'
    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434'
    process.env.OLLAMA_MODEL = 'gpt-oss:20b'
    process.env.OLLAMA_TIMEOUT_MS = '15000'
    const config = new BackendConfigService()
    expect(config.llmProvider).toBe(LlmProviderMode.OLLAMA)
    expect(config.ollamaTimeoutMs).toBe(15_000)
    expect(config.ollamaContextTokens).toBe(2_048)
  })

  it('provides bounded latency and explicit model-residency settings', () => {
    const config = new BackendConfigService()
    expect(config.ollamaTotalBudgetMs).toBe(8_000)
    expect(config.ollamaKeepAlive).toBe('10m')
    expect(config.ollamaWarmupOnStart).toBe(false)
    expect(config.ollamaCacheMaxEntries).toBe(256)
    process.env.OLLAMA_KEEP_ALIVE = 'forever'
    expect(() => config.ollamaKeepAlive).toThrow('OLLAMA_KEEP_ALIVE')
  })
})
