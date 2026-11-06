import 'dotenv/config'

const baseUrl = process.env.OLLAMA_BASE_URL?.replace(/\/+$/, '')
const model = process.env.OLLAMA_MODEL

if (!baseUrl || !model) {
  throw new Error(
    'OLLAMA_BASE_URL and OLLAMA_MODEL are required for the Ollama smoke test.',
  )
}

const response = await fetch(new URL('api/chat', `${baseUrl}/`), {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    model,
    stream: false,
    messages: [
      {
        role: 'user',
        content: '"비빔밥", "한식"만 근거로 한국어 추천 이유 한 문장을 작성하세요.',
      },
    ],
    options: { temperature: 0, num_predict: 32, num_ctx: 2048 },
    keep_alive: '1m',
    ...(process.env.OLLAMA_THINK_LEVEL
      ? { think: process.env.OLLAMA_THINK_LEVEL }
      : {}),
  }),
  signal: AbortSignal.timeout(Number(process.env.OLLAMA_TIMEOUT_MS ?? 15_000)),
})

if (!response.ok) {
  throw new Error(`Ollama smoke test failed with HTTP ${response.status}.`)
}
const payload = await response.json()
if (typeof payload?.message?.content !== 'string' || !payload.message.content.trim()) {
  throw new Error('Ollama smoke test returned no message.content.')
}
console.log('Ollama chat smoke test passed.')
