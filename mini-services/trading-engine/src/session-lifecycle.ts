/**
 * Session lifecycle — market open/close transitions.
 *  - open:  recover QUEUED / PENDING orders (executed on first ticks)
 *  - close: expire unfilled DAY orders (NSE behavior)
 */
import type { Server } from 'socket.io'
import { WS_EVENTS, type OrderUpdatePayload } from '@shared/socket-events'
import { repoDb } from '@server/execution-repository'
import { emitPortfolioUpdate } from './matching-worker'
import { state } from './state'

let io: Server | null = null

export function bindSessionLifecycle(io_: Server): void {
  io = io_
}

/** Market just opened: activate QUEUED orders (they execute on the next tick). */
export async function runQueuedRecovery(market: 'NSE' | 'US' = 'NSE'): Promise<void> {
  const queued = await repoDb.order.findMany({
    where: { status: { in: ['QUEUED', 'PENDING'] } },
    take: 1000,
  })
  const { marketKindForSymbol } = await import('@shared/market-hours')
  const scoped = queued.filter(o => marketKindForSymbol(o.symbol) === market)
  for (const order of scoped) {
    try {
      if (order.status === 'QUEUED') {
        await repoDb.order.update({
          where: { id: order.id },
          data: { status: order.type === 'MARKET' ? 'PENDING' : 'OPEN' },
        })
      }
      if (order.type === 'MARKET') {
        // fetch a fresh quote and execute immediately
        const { fetchQuoteNow } = await import('./ingest')
        const tick = state.quotes.get(order.symbol) ?? (await fetchQuoteNow(order.symbol).catch(() => null))
        if (tick) {
          const { executeOrderWithQuote } = await import('@server/execution-repository')
          const outcome = await executeOrderWithQuote(order.id, {
            symbol: tick.symbol,
            ltp: String(tick.ltp),
            ts: tick.ts,
            receivedAt: tick.receivedAt,
            source: tick.source,
          })
          if (outcome) {
            emitOrderUpdate(order.userId, outcome.order.id, outcome.order.status)
            await emitPortfolioUpdate(order.userId)
          }
        }
      }
    } catch (err) {
      console.error(`[session] queued recovery failed for ${order.id}:`, err)
    }
  }
  if (scoped.length > 0) console.log(`[session] recovered ${scoped.length} queued/pending ${market} orders`)
}

/** Market closed: expire unfilled DAY orders for the given market. */
export async function expireDayOrders(market: 'NSE' | 'US' = 'NSE'): Promise<void> {
  const { marketKindForSymbol } = await import('@shared/market-hours')
  const openOrders = (await repoDb.order.findMany({
    where: { status: { in: ['OPEN', 'PARTIALLY_FILLED'] } },
    take: 2000,
  })).filter(o => marketKindForSymbol(o.symbol) === market)
  let expired = 0
  for (const order of openOrders) {
    try {
      const updated = await repoDb.order.updateMany({
        where: { id: order.id, status: { in: ['OPEN', 'PARTIALLY_FILLED'] as never[] } },
        data: { status: 'EXPIRED' },
      })
      if (updated.count > 0) {
        expired++
        emitOrderUpdate(order.userId, order.id, 'EXPIRED')
      }
    } catch {
      // race with a simultaneous fill — safe to skip
    }
  }
  console.log(`[session] expired ${expired} ${market} DAY orders at close`)
}

function emitOrderUpdate(userId: string, orderId: string, status: string): void {
  const payload: OrderUpdatePayload = {
    order: {
      id: orderId,
      symbol: '',
      side: 'BUY',
      type: 'MARKET',
      status,
      quantity: 0,
      filledQuantity: 0,
      avgFillPrice: null,
      totalCharges: '0',
      rejectReason: status === 'EXPIRED' ? 'DAY order expired at market close' : null,
    },
    fills: [],
  }
  io?.to(`user:${userId}`).emit(WS_EVENTS.ORDER_UPDATE, payload)
}
