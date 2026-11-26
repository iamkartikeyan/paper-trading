/**
 * PGlite-backed Postgres wire server for local Supabase-compatible testing.
 * Serves REAL Postgres wire protocol on 0.0.0.0:5439 — Prisma connects to it
 * exactly like it would to Supabase. Bound to all interfaces so the public
 * preview deployment (which runs outside this sandbox) can reach the DB too.
 * Run: bun scripts/pglite-server.ts
 */
import { mkdirSync, renameSync } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.resolve(__dirname, '../db/pglite-data')
mkdirSync(DATA_DIR, { recursive: true })

async function startServer(dir: string) {
  const pgliteInstance = new PGlite(dir)
  const socketServer = new PGLiteSocketServer({ db: pgliteInstance, port: 5439, host: '0.0.0.0', maxConnections: 64 })
  await socketServer.start()
  return { pgliteInstance, socketServer }
}

try {
  await startServer(DATA_DIR)
} catch (err) {
  console.warn(`[pglite] Init failed (${err}) — quarantining stale data dir and retrying with fresh DB...`)
  const quarantined = `${DATA_DIR}.quarantine-${Date.now()}`
  renameSync(DATA_DIR, quarantined)
  mkdirSync(DATA_DIR, { recursive: true })
  await startServer(DATA_DIR)
}

console.log('[pglite] Postgres wire server ready on 0.0.0.0:5439 (multiple connections, query-level queueing)')
// keep alive
setInterval(() => {}, 1 << 30)
