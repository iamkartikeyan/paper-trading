import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, requireAuth } from '@/lib/server/api-helpers'

/** POST /api/portfolio/funds — add or withdraw VIRTUAL funds (paper trading only). */
export async function POST(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response

  const body = await req.json().catch(() => ({}))
  const action = body.action === 'WITHDRAW' ? 'WITHDRAW' : 'ADD'
  const amount = Number(body.amount)

  if (!Number.isFinite(amount) || amount <= 0) return fail(400, 'INVALID_AMOUNT', 'Amount must be a positive number')
  if (amount > 50_000_00) return fail(400, 'LIMIT', 'Maximum ₹50,00,000 per transaction')

  const portfolio = await db.portfolio.findFirst({ where: { userId: auth.claims.sub } })
  if (!portfolio) return fail(404, 'NO_PORTFOLIO', 'Portfolio not found')

  if (action === 'WITHDRAW' && Number(portfolio.cashBalance) < amount) {
    return fail(400, 'INSUFFICIENT_FUNDS', 'Cannot withdraw more than the available balance')
  }

  const delta = action === 'ADD' ? amount : -amount
  const [updated] = await db.$transaction([
    db.portfolio.update({ where: { id: portfolio.id }, data: { cashBalance: { increment: delta } } }),
    db.ledgerEntry.create({
      data: {
        portfolioId: portfolio.id,
        type: action === 'ADD' ? 'CASH_CREDIT' : 'CASH_DEBIT',
        amount: amount.toFixed(2),
        referenceType: action === 'ADD' ? 'VIRTUAL_DEPOSIT' : 'VIRTUAL_WITHDRAWAL',
        description: action === 'ADD' ? 'Virtual funds added (demo)' : 'Virtual funds withdrawn (demo)',
      },
    }),
  ])

  return ok({ cash: updated.cashBalance.toString(), action, amount: amount.toFixed(2) })
}
