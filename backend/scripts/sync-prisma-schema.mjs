import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const backendDirectory = resolve(scriptDirectory, '..')
const sourcePath = resolve(backendDirectory, '..', 'data', 'prisma', 'schema.prisma')
const targetPath = resolve(backendDirectory, 'prisma', 'schema.prisma')

let sourceSchema
let sourceLabel = sourcePath

if (existsSync(sourcePath)) {
  sourceSchema = readFileSync(sourcePath, 'utf8')
} else {
  try {
    sourceSchema = execFileSync(
      'git',
      ['show', 'origin/main:data/prisma/schema.prisma'],
      {
        cwd: backendDirectory,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    )
    sourceLabel = 'origin/main:data/prisma/schema.prisma'
  } catch {
    // Sparse worktrees and restricted CI can lack /data and be unable to read
    // Git metadata. Preserve the previously synced, ignored schema so build
    // and in-memory tests remain available; database deployment still requires
    // a fresh schema sync from Data's owned source.
    if (!existsSync(targetPath)) {
      throw new Error(
        `No Data-owned Prisma schema or cached schema is available at ${sourcePath}`,
      )
    }
    sourceSchema = readFileSync(targetPath, 'utf8')
    sourceLabel = `${targetPath} (cached)`
  }
}
const generator = `generator client {
  provider     = "prisma-client"
  output       = "../src/generated/prisma"
  moduleFormat = "cjs"
}`
const backendSchema = sourceSchema.replace(
  /generator client \{[\s\S]*?\n\}/,
  generator,
)

if (!/generator client \{[\s\S]*?\n\}/.test(sourceSchema)) {
  throw new Error(`Unable to replace Prisma generator block in ${sourcePath}`)
}

mkdirSync(dirname(targetPath), { recursive: true })
writeFileSync(targetPath, backendSchema, 'utf8')
console.log(`Synced Prisma schema: ${sourceLabel} -> ${targetPath}`)
