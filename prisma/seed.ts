/**
 * Seed — user accounts + default watchlists ONLY.
 * NEVER seeds any market data (prices/candles are always live from the provider).
 *
 * Run: bun prisma/seed.ts
 */
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const db = new PrismaClient()

const INITIAL_CASH = '1000000'

async function seedUser(opts: {
  email: string
  name: string
  password: string
  role?: 'USER' | 'ADMIN'
  watchlistSymbols: string[]
}) {
  const existing = await db.user.findUnique({ where: { email: opts.email } })
  if (existing) {
    console.log(`↷ ${opts.email} already exists — skipping`)
    return existing
  }
  const passwordHash = await bcrypt.hash(opts.password, 10)
  const user = await db.user.create({
    data: {
      email: opts.email,
      name: opts.name,
      passwordHash,
      isVerified: true, // seeded accounts are pre-verified for immediate demo use
      role: opts.role ?? 'USER',
      portfolios: { create: { name: 'Main Portfolio', cashBalance: INITIAL_CASH, realizedPnl: '0' } },
    },
    include: { portfolios: true },
  })
  const portfolio = user.portfolios[0]
  await db.ledgerEntry.create({
    data: {
      portfolioId: portfolio.id,
      type: 'CASH_CREDIT',
      amount: INITIAL_CASH,
      referenceType: 'SIGNUP',
      description: 'Initial virtual capital allocation (seed)',
    },
  })
  await db.portfolioSnapshot.create({
    data: { portfolioId: portfolio.id, timestamp: new Date(), totalValue: INITIAL_CASH, cash: INITIAL_CASH, invested: '0' },
  })
  const wl = await db.watchlist.create({ data: { userId: user.id, name: 'My Watchlist' } })
  await db.watchlistItem.createMany({
    data: opts.watchlistSymbols.map((symbol, i) => ({ watchlistId: wl.id, symbol, position: i })),
  })
  console.log(`✓ ${opts.role === 'ADMIN' ? 'admin' : 'demo'} user: ${opts.email} / ${opts.password}`)
  return user
}

async function main() {
  console.log('Seeding TradeSim Pro (users + watchlists only — NO market data)…')
  await seedUser({
    email: 'demo@tradesim.pro',
    name: 'Demo Trader',
    password: 'Demo@12345',
    watchlistSymbols: ['RELIANCE.NS', 'TCS.NS', 'HDFCBANK.NS', 'INFY.NS', 'ICICIBANK.NS', 'SBIN.NS', 'ITC.NS', 'TATAMOTORS.NS'],
  })
  await seedUser({
    email: 'admin@tradesim.pro',
    name: 'Platform Admin',
    password: 'Admin@12345',
    role: 'ADMIN',
    watchlistSymbols: ['^NSEI', 'RELIANCE.NS', 'TCS.NS'],
  })
  console.log('Seed complete.')
}

main()
  .catch(e => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
