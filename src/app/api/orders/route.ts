import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, requireAuth, parseBody } from '@/lib/server/api-helpers'
import { validateOrderDraft, dec, type QuoteSnapshot } from '@engine/engine'
import { computeReservedSellQty, executeOrderWithQuote, openPendingOrder } from '@/lib/server/execution-repository'
import { engineGetQuotes, engineExecuteOrder, engineRefreshSymbols, EngineUnavailableError } from '@/lib/server/internal-client'
import { getMarketStatusForSymbol } from '@shared/market-hours'
import { COMPANY_MAP, ETF_MAP } from '@shared/instruments-data'
import { ensureInstrument, getLiveQuotesDirect } from '@/lib/server/market-data'

const createSchema = z.object({
  symbol: z.string().min(1).max(20),
  side: z.enum(['BUY', 'SELL']),
  type: z.enum(['MARKET', 'LIMIT', 'SL', 'SL_M']),
  quantity: z.number().int().min(1).max(100000),
  price: z.number().positive().optional().nullable(),
  triggerPrice: z.number().positive().optional().nullable(),
})

/** GET /api/orders?status=&side=&type=&symbol=&from=&to=&page= */
export async function GET(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const url = new URL(req.url)
  const status = url.searchParams.get('status')
  const side = url.searchParams.get('side')
  const type = url.searchParams.get('type')
  const symbol = url.searchParams.get('symbol')
  const page = Math.max(1, Number(url.searchParams.get('page') ?? 1))
  const pageSize = Math.min(100, Number(url.searchParams.get('pageSize') ?? 50))

  const where: any = { userId: auth.claims.sub }
  if (status) where.status = { in: status.split(',') }
  if (side) where.side = side
  if (type) where.type = type
  if (symbol) where.symbol = symbol

  const [orders, total] = await Promise.all([
    db.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    db.order.count({ where }),
  ])
  return ok({ orders, total, page, pageSize })
}

/** POST /api/orders — requires Idempotency-Key header */
export async function POST(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response

  const idempotencyKey = req.headers.get('idempotency-key') ?? req.headers.get('x-idempotency-key')
  if (!idempotencyKey) return fail(400, 'MISSING_IDEMPOTENCY_KEY', 'The Idempotency-Key header is required')

  const parsed = await parseBody(req, createSchema)
  if ('response' in parsed) return parsed.response
  const draft = parsed.data

  // idempotent replay: identical key returns the original order
  const existing = await db.order.findUnique({ where: { idempotencyKey }, include: { trades: true } })
  if (existing) {
    if (existing.userId !== auth.claims.sub) return fail(403, 'FORBIDDEN', 'Idempotency key belongs to another session')
    return ok({ order: existing, trades: existing.trades, idempotentReplay: true })
  }

  const user = await db.user.findUnique({ where: { id: auth.claims.sub }, include: { portfolios: true } })
  if (!user || user.portfolios.length === 0) return fail(404, 'NO_PORTFOLIO', 'No portfolio found for user')
  const portfolio = user.portfolios[0]

  // symbol must be a real, resolvable instrument (metadata only — never price data)
  const known = (await ensureInstrument(draft.symbol)) || COMPANY_MAP.has(draft.symbol) || ETF_MAP.has(draft.symbol)

  // live quote from the engine cache, or direct Yahoo Finance fallback on serverless hosts
  let quote: QuoteSnapshot | null = null
  try {
    const { ticks } = await engineGetQuotes([draft.symbol])
    const t = ticks[0]
    if (t) quote = { symbol: t.symbol, ltp: String(t.ltp), ts: t.ts, receivedAt: t.receivedAt, source: t.source }
  } catch {
    const direct = await getLiveQuotesDirect([draft.symbol]).catch(() => [])
    const t = direct[0]
    if (t) quote = { symbol: t.symbol, ltp: String(t.ltp), ts: t.ts, receivedAt: Date.now(), source: t.source ?? 'yahoo:direct' }
  }

  // holdings + reserved sell quantity for short-sell protection
  const holding = await db.holding.findUnique({
    where: { portfolioId_symbol: { portfolioId: portfolio.id, symbol: draft.symbol } },
  })
  const reservedSellQty = await computeReservedSellQty(portfolio.id, draft.symbol)
  const holdings: Record<string, { quantity: number; avgBuyPrice: string }> = {}
  if (holding && holding.quantity > 0) holdings[draft.symbol] = { quantity: holding.quantity, avgBuyPrice: holding.avgBuyPrice.toString() }

  const marketStatus = getMarketStatusForSymbol(draft.symbol)
  const validation = validateOrderDraft(
    {
      symbol: draft.symbol,
      side: draft.side,
      type: draft.type,
      quantity: draft.quantity,
      price: draft.price != null ? String(draft.price) : null,
      triggerPrice: draft.triggerPrice != null ? String(draft.triggerPrice) : null,
    },
    {
      quote,
      portfolio: { cash: portfolio.cashBalance.toString(), realizedPnl: portfolio.realizedPnl.toString(), holdings },
      reservedSellQty,
      marketOpen: marketStatus.isOpen,
      now: Date.now(),
      maxQuoteAgeMs: 5000,
    }
  )
  if (!validation.ok) return fail(422, validation.code, validation.message)

  // unknown symbol + no live quote → cannot trade it
  if (!known && !quote) {
    return fail(404, 'SYMBOL_NOT_FOUND', `Symbol ${draft.symbol} is not tradable — search for a valid NSE/BSE/US symbol`)
  }

  const initialStatus = marketStatus.isOpen ? 'PENDING' : 'QUEUED'
  const order = await db.order.create({
    data: {
      userId: user.id,
      portfolioId: portfolio.id,
      symbol: draft.symbol,
      side: draft.side,
      type: draft.type,
      quantity: draft.quantity,
      price: draft.price != null ? dec(draft.price).toDecimalPlaces(4).toString() : null,
      triggerPrice: draft.triggerPrice != null ? dec(draft.triggerPrice).toDecimalPlaces(4).toString() : null,
      status: initialStatus,
      idempotencyKey,
    },
  })

  // Ask the engine to execute now (MARKET) or open it (LIMIT/SL/SL-M).
  // If the engine is momentarily unavailable the order stays PENDING/QUEUED and
  // the engine's recovery loop picks it up — never lost, never duplicated.
  let execution: Awaited<ReturnType<typeof engineExecuteOrder>> | null = null
  let engineError: string | null = null
  if (marketStatus.isOpen) {
    try {
      execution = await engineExecuteOrder(order.id)
    } catch (err) {
      if (err instanceof EngineUnavailableError && quote) {
        try {
          if (draft.type === 'MARKET') {
            await executeOrderWithQuote(order.id, { ...quote, receivedAt: Date.now() })
          } else {
            await openPendingOrder(order.id)
          }
        } catch {
          engineError = 'Trading engine momentarily unavailable — order queued for execution'
        }
      } else {
        engineError = err instanceof EngineUnavailableError ? 'Trading engine momentarily unavailable — order queued for execution' : (err as Error).message
      }
    }
  }

  // make sure the engine tracks this symbol for live ticks
  engineRefreshSymbols().catch(() => {})

  const finalOrder = execution?.order ?? (await db.order.findUnique({ where: { id: order.id } }))
  const trades = await db.trade.findMany({ where: { orderId: order.id } })

  return ok(
    {
      order: finalOrder,
      trades,
      estimate: { charges: validation.estimatedCharges, cost: validation.estimatedCost, referencePrice: validation.referencePrice },
      ...(engineError ? { warning: engineError } : {}),
    },
    201
  )
}
