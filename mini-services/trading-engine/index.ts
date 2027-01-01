/**
 * TradeSim Pro — Trading Engine Service (port 3003)
 *
 * Responsibilities (see docs/SYSTEM_DESIGN.md):
 *  - socket.io server (path "/") broadcasting real-time market + order events
 *  - internal HTTP API (token-guarded) used by the Next.js app
 *  - ingest worker (live provider polling with backoff — never fabricates)
 *  - matching worker (order fills vs live ticks, ACID transactions)
 *  - snapshot worker (5-min portfolio valuations in market hours)
 *  - alerts worker (price crossings)
 *  - nightly historical backfill
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'http'
import { Server, type Socket } from 'socket.io'
import { WS_EVENTS } from '@shared/socket-events'
import { verifyAccessToken } from '@shared/auth-core'
import { getMarketStatus } from '@shared/market-hours'
import { getCache, createCacheFromEnv } from '@shared/cache'
import { repoDb, executeOrderWithQuote, openPendingOrder } from '@server/execution-repository'

import { state } from './src/state'
import { startIngest, refreshDynamicSymbols, getQuotes, fetchQuoteNow } from './src/ingest'
import { bindMatchingWorker, emitPortfolioUpdate } from './src/matching-worker'
import { bindAlertsWorker } from './src/alerts-worker'
import { bindSessionLifecycle, runQueuedRecovery, expireDayOrders } from './src/session-lifecycle'
import { startSnapshotWorker, startSnapshotCleanup } from './src/snapshot-worker'
import { startBackfillScheduler, backfillSymbol, backfillAll, type BackfillResult } from './src/backfill'

// Prevent third-party background rejections (e.g. smartapi public-ip lookup on sleep/wake) from crashing the engine
process.on('unhandledRejection', err => {
  console.warn('[engine] ignored unhandledRejection:', err instanceof Error ? err.message : String(err))
})

const PORT = Number(process.env.ENGINE_PORT ?? 3003)
const INTERNAL_PORT = Number(process.env.ENGINE_INTERNAL_PORT ?? 3103)
const INTERNAL_TOKEN = process.env.INTERNAL_API_TOKEN ?? 'dev-internal-token'

// socket.io gets its own HTTP server (path '/'), exactly like the gateway
// expects — no other request handlers on this port.
const httpServer = createServer()

// Single-port cloud mode (Render/Fly/Railway expose one port): the token-
// guarded /internal API and /healthz ride the SAME public port as socket.io.
// socket.io's path moves to /engine-ws so engine.io delegates every
// non-socket request back to the saved listener below (engine.io wipes all
// pre-existing 'request' listeners on attach and re-dispatches the ones that
// survive its path check).
const COMBINED_PORT = process.env.ENGINE_COMBINED_PORT === '1'
const WS_PATH = COMBINED_PORT ? (process.env.ENGINE_WS_PATH ?? '/engine-ws') : '/'
if (COMBINED_PORT) {
  httpServer.on('request', (req, res) => {
    const p = (req.url ?? '/').split('?')[0]
    if (p === '/healthz' || p.startsWith('/internal')) {
      handleInternal(req, res).catch(err => {
        console.error('[internal-http] fatal:', err)
        if (!res.headersSent) json(res, 500, { error: 'fatal' })
      })
      return
    }
    json(res, 404, { error: 'not found', hint: 'socket.io lives at ' + WS_PATH })
  })
}

const io = new Server(httpServer, {
  path: WS_PATH,
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingTimeout: 60000,
  pingInterval: 25000,
})

// internal REST API lives on a separate localhost-only port
const internalServer = createServer()

// ---------------------------------------------------------------------------
// socket.io — client connections
// ---------------------------------------------------------------------------

io.on('connection', (socket: Socket) => {
  state.wsClients = io.engine.clientsCount
  console.log(`[ws] connect ${socket.id} (clients: ${state.wsClients})`)

  // immediately send the current market/engine status to the new client
  const status = getMarketStatus()
  socket.emit(WS_EVENTS.MARKET_STATUS, {
    marketOpen: status.isOpen,
    phase: status.phase,
    data: state.quality,
    serverTime: Date.now(),
    istTime: status.istTime,
  })

  socket.on(WS_EVENTS.AUTH, (payload: { token?: string }) => {
    const claims = payload?.token ? verifyAccessToken(payload.token) : null
    if (!claims) {
      socket.emit(WS_EVENTS.AUTH_ERROR, { message: 'Invalid or expired token' })
      return
    }
    socket.data.userId = claims.sub
    socket.join(`user:${claims.sub}`)
    socket.emit(WS_EVENTS.AUTH_OK, { userId: claims.sub })
  })

  socket.on(WS_EVENTS.SUBSCRIBE, (payload: { symbols?: string[] }) => {
    const symbols = Array.isArray(payload?.symbols) ? payload.symbols.slice(0, 100) : []
    for (const s of symbols) socket.join(`symbol:${s}`)
    // immediately push the latest known ticks (real data, possibly stale-flagged)
    const ticks = getQuotes(symbols)
    if (ticks.length > 0) {
      socket.emit(WS_EVENTS.BATCH_TICKS, {
        ticks,
        marketOpen: getMarketStatus().isOpen,
        serverTime: Date.now(),
      })
    }
  })

  socket.on(WS_EVENTS.UNSUBSCRIBE, (payload: { symbols?: string[] }) => {
    for (const s of payload?.symbols ?? []) socket.leave(`symbol:${s}`)
  })

  socket.on('disconnect', () => {
    state.wsClients = io.engine.clientsCount
    console.log(`[ws] disconnect ${socket.id} (clients: ${state.wsClients})`)
  })
})

// ---------------------------------------------------------------------------
// Internal HTTP API (same port, token-guarded) — called by the Next.js app
// ---------------------------------------------------------------------------

async function readBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return {}
  }
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

async function handleInternal(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`)
  const path = url.pathname
  const token = req.headers['x-internal-token']

  if (path.startsWith('/internal')) {
    if (token !== INTERNAL_TOKEN) {
      json(res, 401, { error: 'invalid internal token' })
      return
    }
    try {
      // --- execute an order (MARKET now / activate LIMIT) --------------------
      if (path === '/internal/execute' && req.method === 'POST') {
        const body = await readBody(req)
        const orderId: string = body.orderId
        if (!orderId) return json(res, 400, { error: 'orderId required' })
        const orderRow = await repoDb.order.findUnique({ where: { id: orderId } })
        if (!orderRow) return json(res, 404, { error: 'order not found' })
        if (!['PENDING', 'QUEUED'].includes(orderRow.status)) {
          return json(res, 200, { order: orderRow, alreadyProcessed: true })
        }

        if (orderRow.type === 'MARKET') {
          const tick = state.quotes.get(orderRow.symbol) ?? (await fetchQuoteNow(orderRow.symbol).catch(() => null))
          if (!tick) {
            await repoDb.order.update({
              where: { id: orderRow.id },
              data: { status: 'REJECTED', rejectReason: 'No live quote available — try again shortly' },
            })
            const rejected = await repoDb.order.findUnique({ where: { id: orderId } })
            return json(res, 200, { order: rejected })
          }
          const outcome = await executeOrderWithQuote(orderId, {
            symbol: tick.symbol,
            ltp: String(tick.ltp),
            ts: tick.ts,
            receivedAt: tick.receivedAt,
            source: tick.source,
          })
          if (outcome) {
            await emitPortfolioUpdate(orderRow.userId)
            return json(res, 200, {
              order: outcome.order,
              trade: outcome.result.trade ? { ...outcome.result.trade, id: outcome.tradeId } : null,
              notes: outcome.result.notes,
            })
          }
          const unchanged = await repoDb.order.findUnique({ where: { id: orderId } })
          return json(res, 200, { order: unchanged })
        } else {
          // LIMIT / SL / SL-M → open for the matching worker
          await openPendingOrder(orderId)
          const opened = await repoDb.order.findUnique({ where: { id: orderId } })
          return json(res, 200, { order: opened })
        }
      }

      // --- cached quotes (served to the web app's market endpoints) ----------
      if (path === '/internal/quotes' && req.method === 'GET') {
        const symbols = (url.searchParams.get('symbols') ?? '').split(',').map(s => s.trim()).filter(Boolean)
        const ticks = getQuotes(symbols)
        return json(res, 200, { ticks, quality: state.quality, lastTickAt: state.lastTickAt })
      }

      // --- gainers / losers (computed from real live universe quotes) ---------
      if (path === '/internal/gainers-losers' && req.method === 'GET') {
        const ranked = Array.from(state.quotes.values())
          .filter(t => !t.symbol.startsWith('^') && t.volume > 0 && !t.stale && !t.source?.startsWith('sim'))
          .sort((a, b) => b.changePct - a.changePct)
        return json(res, 200, {
          gainers: ranked.slice(0, 5).map(t => ({ symbol: t.symbol, ltp: t.ltp, changePct: t.changePct })),
          losers: ranked.slice(-5).reverse().map(t => ({ symbol: t.symbol, ltp: t.ltp, changePct: t.changePct })),
        })
      }

      // --- indices ------------------------------------------------------------
      if (path === '/internal/indices' && req.method === 'GET') {
        const indices = getQuotes(['^NSEI', '^BSESN', '^NSEBANK'])
        return json(res, 200, { indices, quality: state.quality })
      }

      // --- force symbol-set rebuild -------------------------------------------
      if (path === '/internal/refresh-symbols' && req.method === 'POST') {
        await refreshDynamicSymbols()
        return json(res, 200, { activeSymbols: state.activeSymbols.size })
      }

      // --- health / status ------------------------------------------------------
      if (path === '/internal/status' && req.method === 'GET') {
        return json(res, 200, state.statusPayload())
      }

      // --- manual historical backfill -------------------------------------------
      if (path === '/internal/backfill' && req.method === 'POST') {
        const body = await readBody(req)
        if (body.symbol) {
          const result: BackfillResult = await backfillSymbol(String(body.symbol), (body.timeframe ?? '1D') as never)
          return json(res, 200, result)
        }
        const results = await backfillAll()
        return json(res, 200, { results })
      }

      // --- generic emit (Next.js → client notification) --------------------------
      if (path === '/internal/emit' && req.method === 'POST') {
        const body = await readBody(req)
        if (body.room && body.event) {
          io.to(String(body.room)).emit(String(body.event), body.payload ?? {})
          return json(res, 200, { ok: true })
        }
        return json(res, 400, { error: 'room and event required' })
      }

      if (path === '/internal/snapshots' && req.method === 'POST') {
        const { takeSnapshots } = await import('./src/snapshot-worker')
        const written = await takeSnapshots()
        return json(res, 200, { written })
      }

      return json(res, 404, { error: 'unknown internal endpoint' })
    } catch (err) {
      console.error('[internal] error:', err)
      return json(res, 500, { error: err instanceof Error ? err.message : 'internal error' })
    }
  }

  if (path === '/healthz') {
    return json(res, 200, { ok: true, service: 'trading-engine', uptimeSec: state.uptimeSec })
  }

  json(res, 404, { error: 'not found' })
}

internalServer.on('request', (req, res) => {
  handleInternal(req, res).catch(err => {
    console.error('[internal-http] fatal:', err)
    if (!res.headersSent) json(res, 500, { error: 'fatal' })
  })
})

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function boot(): Promise<void> {
  console.log('[engine] booting…')

  // SQLite WAL for safe concurrent access with the web app process —
  // Postgres/Supabase needs nothing (logged by Prisma otherwise)
  if ((process.env.DATABASE_URL ?? '').startsWith('file:')) {
    try {
      await repoDb.$queryRawUnsafe('PRAGMA journal_mode=WAL;')
      await repoDb.$queryRawUnsafe('PRAGMA busy_timeout=5000;')
    } catch {
      // pragma is best-effort; sqlite always accepts it
    }
  }

  // cache (memory in sandbox, redis in production)
  const cache = await createCacheFromEnv()
  const { setCache } = await import('@shared/cache')
  setCache(cache)

  // bind workers
  bindMatchingWorker(io)
  bindAlertsWorker(io)
  bindSessionLifecycle(io)

  // dynamic symbols (watchlists/holdings/alerts/orders) before first poll
  await refreshDynamicSymbols()

  // start ingest + background workers
  startIngest(io)
  startSnapshotWorker()
  startSnapshotCleanup()
  startBackfillScheduler()

  // session recovery on boot
  const nseOpen = getMarketStatus().isOpen
  const usOpen = (await import('@shared/market-hours')).getUSMarketStatus().isOpen
  try {
    if (nseOpen) await runQueuedRecovery('NSE')
    else await expireDayOrders('NSE')
    if (usOpen) await runQueuedRecovery('US')
    else await expireDayOrders('US')
  } catch (err) {
    console.error('[engine] session recovery failed:', err)
  }

  console.log(`[engine] trading engine listening on :${PORT} (provider=${process.env.MARKET_DATA_PROVIDER ?? 'yahoo'})`)
}

httpServer.listen(PORT, () => {
  console.log(`[engine] socket.io server on :${PORT} (gateway: /?XTransformPort=${PORT})`)
  // bind 0.0.0.0 only when the web app reaches this API across services
  const internalHost = process.env.ENGINE_INTERNAL_HOST ?? '127.0.0.1'
  internalServer.listen(INTERNAL_PORT, internalHost, () => {
    console.log(`[engine] internal HTTP API on ${internalHost}:${INTERNAL_PORT}`)
    boot().catch(err => {
      console.error('[engine] boot failed:', err)
      process.exit(1)
    })
  })
})

process.on('SIGTERM', () => {
  console.log('[engine] SIGTERM — shutting down')
  httpServer.close()
  internalServer.close(() => process.exit(0))
})
process.on('SIGINT', () => {
  console.log('[engine] SIGINT — shutting down')
  httpServer.close()
  internalServer.close(() => process.exit(0))
})
