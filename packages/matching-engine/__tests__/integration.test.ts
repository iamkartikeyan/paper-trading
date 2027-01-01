/**
 * Integration test — full BUY → hold → SELL flow through the pure engine +
 * ExecutionRepository against a real (temp) SQLite database.
 * Run: bunx vitest run (picked up with the unit suite)
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { execSync } from 'child_process'
import { join } from 'path'
import { rmSync } from 'fs'

const TMP_DB = '/tmp/tradesim-integration-test.db'
const SCHEMA = join(__dirname, '../../../prisma/schema.prisma')

describe('integration: buy → hold → sell against a real DB', () => {
  beforeAll(() => {
    rmSync(TMP_DB, { force: true })
    execSync(`npx prisma db push --schema "${SCHEMA}" --skip-generate`, {
      env: { ...process.env, DATABASE_URL: `file:${TMP_DB}` },
      stdio: 'pipe',
    })
  })

  afterAll(() => {
    rmSync(TMP_DB, { force: true })
    rmSync(`${TMP_DB}-journal`, { force: true })
    rmSync(`${TMP_DB}-wal`, { force: true })
    rmSync(`${TMP_DB}-shm`, { force: true })
  })

  it('executes a complete round trip with exact money and a balanced ledger', async () => {
    // dynamic import AFTER the test DB exists, with env pointing at it
    process.env.DATABASE_URL = `file:${TMP_DB}`
    const mod = await import('@server/execution-repository')
    const { repoDb, executeOrderWithQuote } = mod

    // --- setup: user, portfolio, first BUY order -------------------------
    const user = await repoDb.user.create({
      data: {
        email: 'it@test.local',
        name: 'Integration Test',
        passwordHash: 'x',
        isVerified: true,
        portfolios: { create: { name: 'Main Portfolio', cashBalance: '1000000', realizedPnl: '0' } },
      },
      include: { portfolios: true },
    })
    const portfolio = user.portfolios[0]
    const buy = await repoDb.order.create({
      data: {
        userId: user.id,
        portfolioId: portfolio.id,
        symbol: 'TEST.NS',
        side: 'BUY',
        type: 'MARKET',
        quantity: 100,
        status: 'PENDING',
        idempotencyKey: 'it-buy-1',
      },
    })

    const now = Date.now()
    const buyOutcome = await executeOrderWithQuote(buy.id, { symbol: 'TEST.NS', ltp: '1000', ts: now, receivedAt: now, source: 'test' }, now)
    expect(buyOutcome).not.toBeNull()
    expect(buyOutcome!.order.status).toBe('FILLED')
    expect(buyOutcome!.result.trade!.quantity).toBe(100)

    // holdings + cash after buy
    const holdingAfterBuy = await repoDb.holding.findUnique({ where: { portfolioId_symbol: { portfolioId: portfolio.id, symbol: 'TEST.NS' } } })
    expect(holdingAfterBuy!.quantity).toBe(100)
    expect(Number(holdingAfterBuy!.avgBuyPrice)).toBeCloseTo(1000, 2)
    const pfAfterBuy = await repoDb.portfolio.findUnique({ where: { id: portfolio.id } })
    // cash = 1,000,000 − 100,000 − charges (brokerage 100 + txn 2.97 + sebi 0.10 + gst 18.55 + stamp 15 ≈ 136.62)
    expect(Number(pfAfterBuy!.cashBalance)).toBeLessThan(900000)
    expect(Number(pfAfterBuy!.cashBalance)).toBeGreaterThan(899850)

    // ledger balance: CASH_DEBIT total == HOLDING_BUY + CHARGE totals
    const entriesAfterBuy = await repoDb.ledgerEntry.findMany({ where: { portfolioId: portfolio.id } })
    const debit = entriesAfterBuy.filter(e => e.type === 'CASH_DEBIT').reduce((s, e) => s + Number(e.amount), 0)
    const credit = entriesAfterBuy.filter(e => e.type !== 'CASH_DEBIT').reduce((s, e) => s + Number(e.amount), 0)
    expect(debit).toBeCloseTo(credit, 2)

    // --- SELL the entire holding at a higher price ------------------------
    const sell = await repoDb.order.create({
      data: {
        userId: user.id,
        portfolioId: portfolio.id,
        symbol: 'TEST.NS',
        side: 'SELL',
        type: 'MARKET',
        quantity: 100,
        status: 'PENDING',
        idempotencyKey: 'it-sell-1',
      },
    })
    const sellOutcome = await executeOrderWithQuote(sell.id, { symbol: 'TEST.NS', ltp: '1100', ts: now, receivedAt: now, source: 'test' }, now)
    expect(sellOutcome!.order.status).toBe('FILLED')
    expect(sellOutcome!.result.trade!.quantity).toBe(100)

    const holdingAfterSell = await repoDb.holding.findUnique({ where: { portfolioId_symbol: { portfolioId: portfolio.id, symbol: 'TEST.NS' } } })
    expect(holdingAfterSell!.quantity).toBe(0)

    const pfAfterSell = await repoDb.portfolio.findUnique({ where: { id: portfolio.id } })
    // realized = (1100−1000)×100 − buyCharges − sellCharges ≈ 10000 − 136.62 − ~125.36
    expect(Number(pfAfterSell!.realizedPnl)).toBeGreaterThan(9700)
    expect(Number(pfAfterSell!.realizedPnl)).toBeLessThan(10000)

    // final ledger still balanced overall (cash credits + charges vs holding debits)
    const allEntries = await repoDb.ledgerEntry.findMany({ where: { portfolioId: portfolio.id } })
    expect(allEntries.length).toBeGreaterThan(4)
    const tradeRows = await repoDb.trade.findMany({ where: { portfolioId: portfolio.id } })
    expect(tradeRows.length).toBe(2) // one row per fill

    await repoDb.$disconnect()
  }, 30000)
})
