/**
 * PGlite-backed Postgres wire server for local Supabase-compatible testing.
 * Serves REAL Postgres wire protocol on 0.0.0.0:5439 — Prisma connects to it
 * exactly like it would to Supabase. Bound to all interfaces so the public
 * preview deployment (which runs outside this sandbox) can reach the DB too.
 * Run: bun scripts/pglite-server.ts
 */
import { mkdirSync } from 'fs'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

// IMPORTANT: data MUST live under /home/z/my-project (persistent across
// sandbox recycles). /tmp is wiped on every recycle — that once nuked the
// whole users/portfolios DB and took auth down with it.
const DATA_DIR = '/home/z/my-project/db/pglite-data'
mkdirSync(DATA_DIR, { recursive: true })
const db = new PGlite(DATA_DIR)
const server = new PGLiteSocketServer({ db, port: 5439, host: '0.0.0.0', maxConnections: 64 })
await server.start()
console.log('[pglite] Postgres wire server ready on 0.0.0.0:5439 (multiple connections, query-level queueing)')
// keep alive
setInterval(() => {}, 1 << 30)
