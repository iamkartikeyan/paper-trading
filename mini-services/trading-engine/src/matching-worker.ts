/**
 * Matching worker — on every provider tick, checks all OPEN / PARTIALLY_FILLED
 * orders against the live price and executes fills inside ACID transactions.
 * Broadcasts ORDER_UPDATE / TRADE_EXECUTED / PORTFOLIO_UPDATE to user rooms.
 */
import type { Server } from 'socket.io'
import { WS_EVENTS, type QuoteTick, type OrderUpdatePayload, type TradeExecutedPayload, type PortfolioUpdatePayload } from '@shared/socket-events'
import { repoDb, executeOrderWithQuote, loadPortfolioState } from '@server/execution-repository'
import { valuePortfolio } from '@engine/engine'
import { getMarketStatusForSymbol } from '@shared/market-hours'
import { state } from './state'

let io: Server | null = null

export function bindMatchingWorker(io_: Server): void {
  io = io_
}

export async function runMatchingWorker(ticks: QuoteTick[], marketOpen: boolean): Promise<void> {
  if (ticks.length === 0) return
  const symbols = ticks.map(t => t.symbol)
  const orders = await repoDb.order.findMany({
    where: { status: { in: ['OPEN', 'PARTIALLY_FILLED'] }, symbol: { in: symbols } },
    include: { portfolio: true },
    take: 500,
  })
  if (orders.length === 0) return

  const tickMap = new Map(ticks.map(t => [t.symbol, t]))
  const touchedUserIds = new Set<string>()

  for (const orderRow of orders) {
    const tick = tickMap.get(orderRow.symbol)
    if (!tick) continue
    // never fill against a closed market's last-close ticks (safety net —
    // OPEN orders only exist while their market trades)
    if (!getMarketStatusForSymbol(orderRow.symbol).isOpen) continue
    try {
      const outcome = await executeOrderWithQuote(orderRow.id, {
        symbol: tick.symbol,
        ltp: String(tick.ltp),
        ts: tick.ts,
        receivedAt: tick.receivedAt,
        source: tick.source,
      })
      if (!outcome) continue
      touchedUserIds.add(orderRow.userId)

      // ORDER_UPDATE + TRADE_EXECUTED broadcasts
      const executedTrade = outcome.result.trade
      const fills = executedTrade
        ? [
            {
              id: outcome.tradeId ?? '',
              quantity: executedTrade.quantity,
              price: executedTrade.price,
              charges: executedTrade.charges,
              executedAt: new Date().toISOString(),
            },
          ]
        : []
      const payload: OrderUpdatePayload = {
        order: {
          id: outcome.order.id,
          symbol: outcome.order.symbol,
          side: outcome.order.side as 'BUY' | 'SELL',
          type: outcome.order.type as 'MARKET' | 'LIMIT' | 'SL' | 'SL_M',
          status: outcome.order.status,
          quantity: outcome.order.quantity,
          filledQuantity: outcome.order.filledQuantity,
          avgFillPrice: outcome.order.avgFillPrice ? outcome.order.avgFillPrice.toString() : null,
          totalCharges: outcome.order.totalCharges.toString(),
          rejectReason: outcome.order.rejectReason,
        },
        fills,
      }
      io?.to(`user:${orderRow.userId}`).emit(WS_EVENTS.ORDER_UPDATE, payload)

      if (executedTrade) {
        const tradePayload: TradeExecutedPayload = {
          trade: {
            id: outcome.tradeId ?? '',
            orderId: orderRow.id,
            symbol: outcome.order.symbol,
            side: outcome.order.side as 'BUY' | 'SELL',
            quantity: executedTrade.quantity,
            price: executedTrade.price,
            charges: executedTrade.charges,
            executedAt: new Date().toISOString(),
          },
        }
        io?.to(`user:${orderRow.userId}`).emit(WS_EVENTS.TRADE_EXECUTED, tradePayload)
      }
    } catch (err) {
      console.error(`[matching] order ${orderRow.id} failed:`, err)
    }
  }

  // refresh live portfolio totals for affected users
  for (const userId of touchedUserIds) {
    try {
      const totals = await computeUserTotals(userId)
      if (totals) io?.to(`user:${userId}`).emit(WS_EVENTS.PORTFOLIO_UPDATE, { totals } satisfies PortfolioUpdatePayload)
    } catch {
      // non-fatal
    }
  }
}

export async function computeUserTotals(userId: string): Promise<PortfolioUpdatePayload['totals'] | null> {
  const portfolio = await repoDb.portfolio.findFirst({ where: { userId } })
  if (!portfolio) return null
  const holdings = await repoDb.holding.findMany({ where: { portfolioId: portfolio.id } })
  const prices: Record<string, string> = {}
  const prevCloses: Record<string, string> = {}
  for (const h of holdings) {
    const q = state.quotes.get(h.symbol)
    if (q) prices[h.symbol] = String(q.ltp)
    const pc = state.prevCloses.get(h.symbol)
    if (pc != null) prevCloses[h.symbol] = String(pc)
  }
  const stateP = await loadPortfolioState(portfolio.id)
  const valuation = valuePortfolio(
    {
      cash: stateP.cash,
      realizedPnl: stateP.realizedPnl,
      holdings: stateP.holdings,
      prices,
    },
    prevCloses
  )
  return {
    cash: stateP.cash.toString(),
    invested: valuation.invested,
    totalValue: valuation.totalValue,
    dayPnl: valuation.dayPnl,
    totalPnl: valuation.totalPnl,
    realizedPnl: stateP.realizedPnl.toString(),
    unrealizedPnl: valuation.unrealizedPnl,
  }
}

/** Push a portfolio update for one user (used by /internal/execute too). */
export async function emitPortfolioUpdate(userId: string): Promise<void> {
  const totals = await computeUserTotals(userId)
  if (totals && io) io.to(`user:${userId}`).emit(WS_EVENTS.PORTFOLIO_UPDATE, { totals })
}
