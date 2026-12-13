// Exercise the same TypeScript loader as npm run dev. ts-jest tests alone
// cannot catch missing decorator metadata in a different runtime compiler.
require('reflect-metadata')
process.env.PERSISTENCE_ADAPTER = 'IN_MEMORY'
process.env.AUTH_PROVIDER = 'GUEST_ONLY'
process.env.STORAGE_PROVIDER = 'IN_MEMORY'
process.env.LLM_PROVIDER = 'DISABLED'

const { NestFactory } = require('@nestjs/core')
const { AppModule } = require('../src/app.module')

async function main() {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false })
  try {
    await app.init()
    console.log('Development TypeScript loader: NestJS startup passed (in-memory, no database writes).')
  } finally {
    await app.close()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'NestJS startup failed')
  process.exitCode = 1
})
