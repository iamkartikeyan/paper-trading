/**
 * ExecutionRepository — applies pure engine results to the database inside
 * a single ACID Prisma transaction. Shared by the engine service (tick fills,
 * market-order execution) and the integration test suite.
 *
 * Single-writer discipline: order fills are written ONLY through this module,
 * invoked from the engine service process.
 */
import { PrismaClient, OrderStatus } from '@prisma/client'
import {
  processOrderTick,
  computeCharges,
  validateOrderDraft,
  dec,
  type EngineOrder,
  type PortfolioState,
  type QuoteSnapshot,
  type ProcessResult,
} from '@engine/engine'

const globalForRepo = globalThis as unknown as { repoPrisma?: PrismaClient }

export const repoDb: PrismaClient =
  globalForRepo.repoPrisma ??
  new PrismaClient({
    log: ['error', 'warn'],
  })

if (process.env.NODE_ENV !== 'production') globalForRepo.repoPrisma = repoDb

type OrderRow = Awaited<ReturnType<typeof repoDb.order.findFirst>>
type PortfolioRow = Awaited<ReturnType<typeof repoDb.portfolio.findFirst>>

export function toEngineOrder(row: NonNullable<OrderRow>): EngineOrder {
  return {
    id: row.id,
    symbol: row.symbol,
    side: row.side as 'BUY' | 'SELL',
    type: row.type as 'MARKET' | 'LIMIT' | 'SL' | 'SL_M',
    quantity: row.quantity,
    filledQuantity: row.filledQuantity,
    price: row.price ? row.price.toString() : null,
    triggerPrice: row.triggerPrice ? row.triggerPrice.toString() : null,
    status: row.status as EngineOrder['status'],
    isActivated: row.isActivated,
    totalCharges: row.totalCharges.toString(),
    avgFillPrice: row.avgFillPrice ? row.avgFillPrice.toString() : null,
  }
}

export async function loadPortfolioState(portfolioId: string): Promise<PortfolioState> {
  const portfolio = await repoDb.portfolio.findUnique({ where: { id: portfolioId } })
  if (!portfolio) throw new Error(`Portfolio ${portfolioId} not found`)
  const holdings = await repoDb.holding.findMany({ where: { portfolioId } })
  const state: PortfolioState = {
    cash: portfolio.cashBalance.toString(),
    realizedPnl: portfolio.realizedPnl.toString(),
    holdings: {},
  }
  for (const h of holdings) {
    if (h.quantity > 0) state.holdings[h.symbol] = { quantity: h.quantity, avgBuyPrice: h.avgBuyPrice.toString() }
  }
  return state
}

/**
 * Apply one engine execution result atomically.
 * Returns the created trade id (or null) and updated rows.
 */
export async function applyExecution(
  orderRow: NonNullable<OrderRow>,
  result: ProcessResult,
  portfolioRow: NonNullable<PortfolioRow>
): Promise<{ tradeId: string | null }> {
  const o = result.orderAfter
  let tradeId: string | null = null

  await repoDb.$transaction(async tx => {
    // 1. order row
    await tx.order.update({
      where: { id: orderRow.id },
      data: {
        status: o.status as OrderStatus,
        filledQuantity: o.filledQuantity,
        avgFillPrice: o.avgFillPrice != null ? o.avgFillPrice.toString() : null,
        totalCharges: dec(o.totalCharges).toDecimalPlaces(2),
        isActivated: o.isActivated,
        rejectReason: orderRow.status === 'PENDING' && o.status === 'REJECTED' ? (result.notes.find(n => n.code === 'REJECTED')?.message ?? 'Rejected') : orderRow.rejectReason,
      },
    })

    // 2. trade row + portfolio + holdings + ledger (only when a fill occurred)
    if (result.trade) {
      const trade = await tx.trade.create({
        data: {
          orderId: orderRow.id,
          portfolioId: orderRow.portfolioId,
          symbol: result.trade.symbol,
          side: result.trade.side,
          quantity: result.trade.quantity,
          price: dec(result.trade.price).toDecimalPlaces(4),
          charges: dec(result.trade.charges).toDecimalPlaces(2),
          chargesBreakdown: JSON.stringify(result.trade.chargesBreakdown),
          realizedPnl: dec(result.trade.realizedPnl).toDecimalPlaces(2),
        },
      })
      tradeId = trade.id

      await tx.portfolio.update({
        where: { id: orderRow.portfolioId },
        data: {
          cashBalance: dec(result.portfolioAfter.cash).toDecimalPlaces(2),
          realizedPnl: dec(result.portfolioAfter.realizedPnl).toDecimalPlaces(2),
        },
      })

      if (result.holdingAfter && result.holdingAfter.quantity >= 0) {
        await tx.holding.upsert({
          where: { portfolioId_symbol: { portfolioId: orderRow.portfolioId, symbol: orderRow.symbol } },
          create: {
            portfolioId: orderRow.portfolioId,
            symbol: orderRow.symbol,
            quantity: result.holdingAfter.quantity,
            avgBuyPrice: dec(result.holdingAfter.avgBuyPrice).toDecimalPlaces(4),
          },
          update: {
            quantity: result.holdingAfter.quantity,
            avgBuyPrice: dec(result.holdingAfter.avgBuyPrice).toDecimalPlaces(4),
          },
        })
      }

      if (result.ledger.length > 0) {
        await tx.ledgerEntry.createMany({
          data: result.ledger.map(l => ({
            portfolioId: orderRow.portfolioId,
            type: l.type,
            amount: dec(l.amount).toDecimalPlaces(2),
            referenceType: 'TRADE',
            referenceId: trade.id,
            description: l.description,
          })),
        })
      }
    }
  })

  return { tradeId }
}

export interface ExecuteOutcome {
  order: NonNullable<OrderRow>
  result: ProcessResult
  tradeId: string | null
}

/**
 * Execute (or activate) one order against a live quote. Used by:
 *  - POST /internal/execute (MARKET orders placed just now, QUEUED recovery)
 *  - the matching worker per tick
 */
export async function executeOrderWithQuote(orderId: string, quote: QuoteSnapshot, now = Date.now()): Promise<ExecuteOutcome | null> {
  const orderRow = await repoDb.order.findUnique({ where: { id: orderId } })
  if (!orderRow) return null
  const portfolioRow = await repoDb.portfolio.findUnique({ where: { id: orderRow.portfolioId } })
  if (!portfolioRow) return null
  if (!['PENDING', 'QUEUED', 'OPEN', 'PARTIALLY_FILLED'].includes(orderRow.status)) return null

  const engineOrder = toEngineOrder(orderRow)
  const state = await loadPortfolioState(orderRow.portfolioId)

  const result = processOrderTick(engineOrder, state, quote, {
    now,
    maxQuoteAgeMs: 5000,
    fillFraction: Number(process.env.ENGINE_FILL_FRACTION ?? '0.5'),
  })

  // PENDING → OPEN transition for LIMIT-class orders even without a fill
  let finalOrderRow = orderRow
  if (result.orderAfter.status !== orderRow.status || result.orderAfter.filledQuantity !== orderRow.filledQuantity || result.orderAfter.isActivated !== orderRow.isActivated) {
    const applied = await applyExecution(orderRow, result, portfolioRow)
    finalOrderRow = (await repoDb.order.findUnique({ where: { id: orderId } })) ?? orderRow
    return { order: finalOrderRow, result, tradeId: applied.tradeId }
  }
  return { order: orderRow, result, tradeId: null }
}

/** Mark a PENDING order OPEN (no fill attempt) — used for LIMIT/SL placement during market hours. */
export async function openPendingOrder(orderId: string): Promise<void> {
  await repoDb.order.updateMany({ where: { id: orderId, status: 'PENDING' }, data: { status: 'OPEN' as OrderStatus } })
}

/** Validation helper used by the Next.js order-placement API. */
export async function computeReservedSellQty(portfolioId: string, symbol: string): Promise<number> {
  const rows = await repoDb.order.aggregate({
    where: {
      portfolioId,
      symbol,
      side: 'SELL',
      status: { in: ['OPEN', 'PARTIALLY_FILLED', 'PENDING', 'QUEUED'] },
    },
    _sum: { quantity: true, filledQuantity: true },
  })
  return (rows._sum.quantity ?? 0) - (rows._sum.filledQuantity ?? 0)
}

export function estimateChargesForPreview(side: 'BUY' | 'SELL', quantity: number, price: string) {
  return computeCharges(side, quantity, price)
}

export { validateOrderDraft }
