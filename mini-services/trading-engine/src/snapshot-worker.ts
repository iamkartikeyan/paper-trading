/**
 * Snapshot worker — every 5 minutes during market hours, values every
 * portfolio from live quotes and writes portfolio_snapshots (equity curve,
 * leaderboard periods, ATH detection). Also prunes snapshots > 365 days.
 */
import { repoDb, loadPortfolioState } from '@server/execution-repository'
import { valuePortfolio } from '@engine/engine'
import { isMarketOpen } from '@shared/market-hours'
import { state } from './state'

const SNAPSHOT_INTERVAL_MS = 5 * 60 * 1000
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000 // check every 6h
let lastSnapshotAt = 0

export function startSnapshotWorker(): void {
  setInterval(async () => {
    try {
      if (!isMarketOpen()) return
      if (Date.now() - lastSnapshotAt < SNAPSHOT_INTERVAL_MS) return
      lastSnapshotAt = Date.now()
      await takeSnapshots()
    } catch (err) {
      console.error('[snapshots] failed:', err)
    }
  }, 60 * 1000)
}

export async function takeSnapshots(): Promise<number> {
  const portfolios = await repoDb.portfolio.findMany({ select: { id: true } })
  const ts = new Date(Math.floor(Date.now() / SNAPSHOT_INTERVAL_MS) * SNAPSHOT_INTERVAL_MS)
  let written = 0
  for (const p of portfolios) {
    try {
      const holdings = await repoDb.holding.findMany({ where: { portfolioId: p.id } })
      const prices: Record<string, string> = {}
      for (const h of holdings) {
        const q = state.quotes.get(h.symbol)
        if (q) prices[h.symbol] = String(q.ltp)
      }
      const pState = await loadPortfolioState(p.id)
      const valuation = valuePortfolio(
        { cash: pState.cash, realizedPnl: pState.realizedPnl, holdings: pState.holdings, prices },
        {}
      )
      await repoDb.portfolioSnapshot.upsert({
        where: { portfolioId_timestamp: { portfolioId: p.id, timestamp: ts } },
        create: { portfolioId: p.id, timestamp: ts, totalValue: valuation.totalValue, cash: pState.cash, invested: valuation.invested },
        update: { totalValue: valuation.totalValue, cash: pState.cash, invested: valuation.invested },
      })
      written++
    } catch (err) {
      console.error(`[snapshots] portfolio ${p.id} failed:`, err)
    }
  }
  console.log(`[snapshots] wrote ${written}/${portfolios.length} snapshots`)
  return written
}

export function startSnapshotCleanup(): void {
  setInterval(async () => {
    try {
      const cutoff = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000)
      const res = await repoDb.portfolioSnapshot.deleteMany({ where: { timestamp: { lt: cutoff } } })
      if (res.count > 0) console.log(`[snapshots] pruned ${res.count} snapshots older than 365d`)
    } catch (err) {
      console.error('[snapshots] cleanup failed:', err)
    }
  }, CLEANUP_INTERVAL_MS)
}
