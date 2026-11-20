/**
 * PGlite-backed Postgres wire server for local Supabase-compatible testing.
 * Serves REAL Postgres wire protocol on 0.0.0.0:5439 — Prisma connects to it
 * exactly like it would to Supabase. Bound to all interfaces so the public
 * preview deployment (which runs outside this sandbox) can reach the DB too.
 * Run: bun scripts/pglite-server.ts
 */
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

const db = new PGlite('/tmp/pglite-tradesim')
const server = new PGLiteSocketServer({ db, port: 5439, host: '0.0.0.0', maxConnections: 64 })
await server.start()
console.log('[pglite] Postgres wire server ready on 0.0.0.0:5439 (multiple connections, query-level queueing)')
// keep alive
setInterval(() => {}, 1 << 30)
