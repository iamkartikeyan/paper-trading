/**
 * TradeSim Pro — Matching Engine unit tests (vitest)
 * 38 cases: charges, limit fills, stop triggers, SL-M, partial/chunked fills,
 * cash constraints, short-sell rejection, staleness, weighted average,
 * realized P&L, ledger balancing, expiry, valuation, decimal precision.
 */
import { describe, it, expect } from 'vitest'
import {
  computeCharges,
  evaluateTick,
  maxAffordableQuantity,
  validateOrderDraft,
  applyFill,
  processOrderTick,
  valuePortfolio,
  isQuoteFresh,
  dec,
  type EngineOrder,
  type PortfolioState,
  type QuoteSnapshot,
} from '../src/engine'

const NOW = 1700000000000
const fresh = (symbol: string, ltp: number | string, ageMs = 1000): QuoteSnapshot => ({
  symbol,
  ltp,
  ts: NOW - ageMs,
  receivedAt: NOW - ageMs + 50,
  source: 'yahoo',
})

const order = (over: Partial<EngineOrder> = {}): EngineOrder => ({
  id: 'o1',
  symbol: 'RELIANCE.NS',
  side: 'BUY',
  type: 'LIMIT',
  quantity: 10,
  filledQuantity: 0,
  price: '1000',
  triggerPrice: null,
  status: 'OPEN',
  isActivated: false,
  totalCharges: '0',
  avgFillPrice: null,
  ...over,
})

const pf = (over: Partial<PortfolioState> = {}): PortfolioState => ({
  cash: '1000000',
  realizedPnl: '0',
  holdings: {},
  ...over,
})

const opts = (over = {}) => ({ now: NOW, maxQuoteAgeMs: 5000, fillFraction: 0.5, ...over })

// ---------------------------------------------------------------------------
// 1. CHARGES
// ---------------------------------------------------------------------------
describe('computeCharges', () => {
  it('1. brokerage is 0.1% of value with ₹5 minimum', () => {
    // value ₹344,475 → 0.1% = ₹344.48 (> min ₹5)
    const c = computeCharges('BUY', 250, '1377.90')
    expect(c.brokerage).toBe('344.48')
    // tiny trade value ₹200 → 0.1% = ₹0.20 → min ₹5 kicks in
    const c2 = computeCharges('BUY', 2, '100')
    expect(c2.brokerage).toBe('5.00')
  })

  it('2. STT 0.1% applies on SELL only', () => {
    const sell = computeCharges('SELL', 10, '1000')
    expect(sell.stt).toBe('10.00')
    const buy = computeCharges('BUY', 10, '1000')
    expect(buy.stt).toBe('0.00')
  })

  it('3. NSE transaction charge is 0.00297% both sides', () => {
    const c = computeCharges('BUY', 10, '1000') // value 10000
    expect(c.txn).toBe('0.30')
  })

  it('4. SEBI fee is ₹10 per crore', () => {
    const c = computeCharges('BUY', 1, '10000000') // 1 crore
    expect(c.sebi).toBe('10.00')
  })

  it('5. GST is 18% on brokerage + txn + SEBI', () => {
    const c = computeCharges('BUY', 10, '1000')
    const expected = dec(c.brokerage).plus(c.txn).plus(c.sebi).times('0.18').toDecimalPlaces(2).toFixed(2)
    expect(c.gst).toBe(expected)
  })

  it('6. stamp duty 0.015% on BUY only', () => {
    const buy = computeCharges('BUY', 10, '1000')
    expect(buy.stamp).toBe('1.50')
    const sell = computeCharges('SELL', 10, '1000')
    expect(sell.stamp).toBe('0.00')
  })

  it('7. total equals the sum of all components (no drift)', () => {
    const c = computeCharges('SELL', 137, '2950.55')
    const sum = dec(c.brokerage).plus(c.stt).plus(c.txn).plus(c.sebi).plus(c.gst).plus(c.stamp).toFixed(2)
    expect(c.total).toBe(sum)
  })
})

// ---------------------------------------------------------------------------
// 2. LIMIT FILL LOGIC
// ---------------------------------------------------------------------------
describe('limit order fills', () => {
  it('8. LIMIT BUY fills when LTP ≤ limit price', () => {
    const e = evaluateTick(order({ side: 'BUY', type: 'LIMIT', price: '1000' }), fresh('X', 999.5), opts())
    expect(e.fillQty).toBeGreaterThan(0)
    expect(e.fillPrice?.toFixed(2)).toBe('999.50')
  })

  it('9. LIMIT BUY does NOT fill when LTP > limit price', () => {
    const e = evaluateTick(order({ side: 'BUY', price: '1000' }), fresh('X', 1000.5), opts())
    expect(e.fillQty).toBe(0)
  })

  it('10. LIMIT BUY fills at exactly the limit price (boundary)', () => {
    const e = evaluateTick(order({ side: 'BUY', price: '1000' }), fresh('X', 1000), opts())
    expect(e.fillQty).toBeGreaterThan(0)
  })

  it('11. LIMIT SELL fills when LTP ≥ limit price', () => {
    const e = evaluateTick(order({ side: 'SELL', price: '1000' }), fresh('X', 1000.5), opts())
    expect(e.fillQty).toBeGreaterThan(0)
  })

  it('12. LIMIT SELL does NOT fill when LTP < limit price', () => {
    const e = evaluateTick(order({ side: 'SELL', price: '1000' }), fresh('X', 999.5), opts())
    expect(e.fillQty).toBe(0)
  })

  it('13. LIMIT fills execute at the better live LTP, not the limit price', () => {
    // buy limit 1000, market dipped to 990 → fill at 990
    const e = evaluateTick(order({ side: 'BUY', price: '1000' }), fresh('X', 990), opts())
    expect(e.fillPrice?.toNumber()).toBe(990)
  })
})

// ---------------------------------------------------------------------------
// 3. STOP / SL-M TRIGGER LOGIC
// ---------------------------------------------------------------------------
describe('stop orders', () => {
  it('14. SL BUY activates only when LTP ≥ trigger', () => {
    const o = order({ side: 'BUY', type: 'SL', price: '1010', triggerPrice: '1000' })
    const before = evaluateTick(o, fresh('X', 999), opts())
    expect(before.activated).toBe(false)
    expect(before.fillQty).toBe(0)
    const at = evaluateTick(o, fresh('X', 1000), opts())
    expect(at.activated).toBe(true)
  })

  it('15. SL SELL activates only when LTP ≤ trigger', () => {
    const o = order({ side: 'SELL', type: 'SL', price: '990', triggerPrice: '1000' })
    const before = evaluateTick(o, fresh('X', 1001), opts())
    expect(before.activated).toBe(false)
    const at = evaluateTick(o, fresh('X', 1000), opts())
    expect(at.activated).toBe(true)
  })

  it('16. SL-M BUY fills at market once triggered', () => {
    const o = order({ side: 'BUY', type: 'SL_M', triggerPrice: '1000', price: null })
    const e = evaluateTick(o, fresh('X', 1002), opts())
    expect(e.activated).toBe(true)
    expect(e.fillQty).toBe(10)
    expect(e.fillPrice?.toNumber()).toBe(1002)
  })

  it('17. SL-M SELL fills at market once triggered', () => {
    const o = order({ side: 'SELL', type: 'SL_M', triggerPrice: '1000', price: null })
    const e = evaluateTick(o, fresh('X', 998), opts())
    expect(e.activated).toBe(true)
    expect(e.fillQty).toBe(10)
    expect(e.fillPrice?.toNumber()).toBe(998)
  })

  it('18. activated SL behaves as a LIMIT (may legitimately not fill after gap)', () => {
    // SL BUY trigger 1000, limit 1005; price gaps to 1010 → activated but limit not met
    const o = order({ side: 'BUY', type: 'SL', price: '1005', triggerPrice: '1000', isActivated: true })
    const e = evaluateTick(o, fresh('X', 1010), opts())
    expect(e.activated).toBe(false) // already activated
    expect(e.fillQty).toBe(0)
    const fill = evaluateTick(o, fresh('X', 1004), opts())
    expect(fill.fillQty).toBeGreaterThan(0)
  })

  it('19. non-triggered SL never fills even if limit condition holds', () => {
    // SL SELL trigger 900 (far), limit 1000, LTP 1005 → limit cond met but not triggered
    const o = order({ side: 'SELL', type: 'SL', price: '1000', triggerPrice: '900' })
    const e = evaluateTick(o, fresh('X', 1005), opts())
    expect(e.fillQty).toBe(0)
    expect(e.activated).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// 4. MARKET ORDERS + STALENESS
// ---------------------------------------------------------------------------
describe('market orders & staleness guard', () => {
  it('20. MARKET fills fully at LTP with fresh quote', () => {
    const e = evaluateTick(order({ type: 'MARKET', price: null }), fresh('X', 1234.5), opts())
    expect(e.fillQty).toBe(10)
    expect(e.fillPrice?.toNumber()).toBe(1234.5)
  })

  it('21. MARKET refuses to execute on stale quote (>5s)', () => {
    const e = evaluateTick(order({ type: 'MARKET', price: null }), fresh('X', 1234.5, 6000), opts())
    expect(e.fillQty).toBe(0)
    expect(e.rejectReason).toBe('STALE_QUOTE')
  })

  it('22. stale quote never executes a PENDING MARKET order — it gets REJECTED', () => {
    const r = processOrderTick(order({ type: 'MARKET', status: 'PENDING', price: null }), pf(), fresh('X', 100, 8000), opts())
    expect(r.orderAfter.status).toBe('REJECTED')
    expect(r.trade).toBeNull()
  })

  it('23. isQuoteFresh boundary: exactly 5s is still fresh', () => {
    const q = fresh('X', 100, 5000)
    expect(isQuoteFresh(q, NOW, 5000)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// 5. PARTIAL / CHUNKED FILLS
// ---------------------------------------------------------------------------
describe('partial and chunked fills', () => {
  it('24. LIMIT order fills in chunks (50% of remaining per touch)', () => {
    const r = processOrderTick(order({ quantity: 100, price: '1000' }), pf(), fresh('X', 995), opts({ fillFraction: 0.5 }))
    expect(r.trade!.quantity).toBe(50)
    expect(r.orderAfter.status).toBe('PARTIALLY_FILLED')
    expect(r.orderAfter.filledQuantity).toBe(50)
  })

  it('25. subsequent tick fills the remainder → FILLED with two trade rows', () => {
    const o = order({ quantity: 100, price: '1000' })
    const r1 = processOrderTick(o, pf(), fresh('X', 995), opts())
    expect(r1.orderAfter.status).toBe('PARTIALLY_FILLED')
    const r2 = processOrderTick(r1.orderAfter, r1.portfolioAfter, fresh('X', 996), opts())
    expect(r2.trade!.quantity).toBe(50)
    expect(r2.orderAfter.status).toBe('FILLED')
    expect(r2.orderAfter.filledQuantity).toBe(100)
  })

  it('26. fillFraction 1.0 fills everything at once', () => {
    const r = processOrderTick(order({ quantity: 100, price: '1000' }), pf(), fresh('X', 995), opts({ fillFraction: 1.0 }))
    expect(r.trade!.quantity).toBe(100)
    expect(r.orderAfter.status).toBe('FILLED')
  })

  it('27. quantity 1 always fills fully (chunk min 1)', () => {
    const r = processOrderTick(order({ quantity: 1, price: '1000' }), pf(), fresh('X', 995), opts({ fillFraction: 0.5 }))
    expect(r.trade!.quantity).toBe(1)
    expect(r.orderAfter.status).toBe('FILLED')
  })

  it('28. avgFillPrice across chunks is the weighted average', () => {
    const o = order({ quantity: 100, price: '1010' })
    const r1 = processOrderTick(o, pf(), fresh('X', 990), opts())
    const r2 = processOrderTick(r1.orderAfter, r1.portfolioAfter, fresh('X', 1010), opts())
    // 50@990 + 50@1010 = 100000 → avg 1000
    expect(r2.orderAfter.avgFillPrice?.toNumber()).toBe(1000)
  })
})

// ---------------------------------------------------------------------------
// 6. CASH CONSTRAINTS
// ---------------------------------------------------------------------------
describe('cash constraints', () => {
  it('29. BUY fill chunk is reduced to affordable quantity (partial by cash)', () => {
    // cash 5000, price 1000, qty 10 → can afford ~4 with charges
    const r = processOrderTick(
      order({ type: 'MARKET', price: null, quantity: 10 }),
      pf({ cash: '5000' }),
      fresh('X', 1000),
      opts({ fillFraction: 1.0 })
    )
    expect(r.trade!.quantity).toBe(4)
    expect(r.orderAfter.status).toBe('PARTIALLY_FILLED')
  })

  it('30. MARKET BUY with zero affordable qty is REJECTED for insufficient funds', () => {
    const r = processOrderTick(
      order({ type: 'MARKET', status: 'PENDING', price: null, quantity: 5 }),
      pf({ cash: '100' }),
      fresh('X', 1000),
      opts()
    )
    expect(r.orderAfter.status).toBe('REJECTED')
    expect(r.trade).toBeNull()
  })

  it('31. cash-constrained LIMIT BUY fills the affordable chunk (partial by cash)', () => {
    const r = processOrderTick(
      order({ type: 'LIMIT', price: '1000', quantity: 50 }),
      pf({ cash: '3000' }),
      fresh('X', 995),
      opts({ fillFraction: 1.0 })
    )
    // 3 shares @995 = 2985 + charges ≈ 6.46 → affordable within 3000 → partial fill
    expect(r.trade).not.toBeNull()
    expect(r.trade!.quantity).toBe(3)
    expect(r.orderAfter.status).toBe('PARTIALLY_FILLED')
  })

  it('32. maxAffordableQuantity solves the charge-inclusive equation exactly', () => {
    // cash 10000, price 1000: 10 × 1000 = 10000 + charges → not affordable; 9 is
    expect(maxAffordableQuantity('10000', '1000', 10)).toBe(9)
    expect(maxAffordableQuantity('100000', '1000', 10)).toBe(10)
  })

  it('33. validation rejects BUY exceeding cash incl. charges', () => {
    const v = validateOrderDraft(
      { symbol: 'X', side: 'BUY', type: 'MARKET', quantity: 20 },
      { quote: fresh('X', 1000), portfolio: pf({ cash: '10000' }), marketOpen: true, now: NOW }
    )
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.code).toBe('INSUFFICIENT_FUNDS')
  })
})

// ---------------------------------------------------------------------------
// 7. SHORT-SELL / HOLDINGS VALIDATION
// ---------------------------------------------------------------------------
describe('short selling is not allowed', () => {
  it('34. SELL validation fails when selling more than held minus reserved', () => {
    const v = validateOrderDraft(
      { symbol: 'X', side: 'SELL', type: 'LIMIT', quantity: 100, price: '1000' },
      {
        quote: fresh('X', 1000),
        portfolio: pf({ holdings: { X: { quantity: 100, avgBuyPrice: '900' } } }),
        reservedSellQty: 40,
        marketOpen: true,
        now: NOW,
      }
    )
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.code).toBe('INSUFFICIENT_HOLDINGS')
  })

  it('35. SELL execution clamps fill to held quantity', () => {
    const r = processOrderTick(
      order({ symbol: 'X', side: 'SELL', type: 'LIMIT', price: '1000', quantity: 150 }),
      pf({ holdings: { X: { quantity: 100, avgBuyPrice: '900' } } }),
      fresh('X', 1000),
      opts({ fillFraction: 1.0 })
    )
    expect(r.trade!.quantity).toBe(100)
  })

  it('36. SELL with no holdings is rejected at execution', () => {
    const r = processOrderTick(
      order({ side: 'SELL', type: 'LIMIT', price: '1000' }),
      pf(),
      fresh('X', 1000),
      opts()
    )
    expect(r.orderAfter.status).toBe('REJECTED')
  })
})

// ---------------------------------------------------------------------------
// 8. AVG PRICE RECALC + REALIZED P&L + LEDGER
// ---------------------------------------------------------------------------
describe('portfolio math', () => {
  it('37. weighted average price after two buys', () => {
    const p = pf()
    const r1 = applyFill(order({ quantity: 10, price: '1000' }), p, 10, '1000', computeCharges('BUY', 10, '1000'))
    const r2 = applyFill(order({ quantity: 10, price: '1000', filledQuantity: 10 }), r1.portfolio, 10, '1100', computeCharges('BUY', 10, '1100'))
    // (10×1000 + 10×1100)/20 = 1050
    expect(r2.holding!.avgBuyPrice.toNumber ? (r2.holding!.avgBuyPrice as any).toNumber() : Number(r2.holding!.avgBuyPrice)).toBe(1050)
  })

  it('38. realized P&L on sell = (price − avg)×qty − charges', () => {
    const p = pf({ holdings: { X: { quantity: 100, avgBuyPrice: '1000' } } })
    const r = applyFill(order({ symbol: 'X', side: 'SELL', quantity: 50, price: '1000' }), p, 50, '1100', computeCharges('SELL', 50, '1100'))
    const gross = 50 * 100 // 5000
    const charges = Number(r.trade.charges)
    expect(Number(r.trade.realizedPnl)).toBeCloseTo(gross - charges, 2)
    expect(Number(r.portfolio.realizedPnl)).toBeCloseTo(gross - charges, 2)
  })

  it('39. BUY debits cash by value + charges; SELL credits net proceeds', () => {
    const p = pf({ cash: '100000' })
    const buy = applyFill(order({ quantity: 10, price: '1000' }), p, 10, '1000', computeCharges('BUY', 10, '1000'))
    const buyCharges = Number(computeCharges('BUY', 10, '1000').total)
    expect(Number(buy.portfolio.cash)).toBeCloseTo(100000 - 10000 - buyCharges, 2)

    const sell = applyFill(
      order({ side: 'SELL', quantity: 10, price: '1000' }),
      buy.portfolio,
      10,
      '1050',
      computeCharges('SELL', 10, '1050')
    )
    const sellCharges = Number(computeCharges('SELL', 10, '1050').total)
    expect(Number(sell.portfolio.cash)).toBeCloseTo(100000 - 10000 - buyCharges + 10500 - sellCharges, 2)
  })

  it('40. ledger is balanced: total debits equal total credits per fill', () => {
    const p = pf({ holdings: { X: { quantity: 100, avgBuyPrice: '1000' } } })
    const buy = applyFill(order({ quantity: 10, price: '1000' }), pf({ cash: '100000' }), 10, '1000', computeCharges('BUY', 10, '1000'))
    const debit = buy.ledger.filter(l => l.type === 'CASH_DEBIT').reduce((s, l) => s + Number(l.amount), 0)
    const credit = buy.ledger.filter(l => l.type !== 'CASH_DEBIT').reduce((s, l) => s + Number(l.amount), 0)
    expect(debit).toBeCloseTo(credit, 2)

    const sell = applyFill(order({ symbol: 'X', side: 'SELL', quantity: 5, price: '1000' }), p, 5, '1100', computeCharges('SELL', 5, '1100'))
    // HOLDING_SELL (asset out) == CASH_CREDIT (net in) + CHARGE (expenses)
    const sDebit = sell.ledger.filter(l => l.type === 'HOLDING_SELL').reduce((s, l) => s + Number(l.amount), 0)
    const sCredit = sell.ledger.filter(l => l.type === 'CASH_CREDIT' || l.type === 'CHARGE').reduce((s, l) => s + Number(l.amount), 0)
    expect(sDebit).toBeCloseTo(sCredit, 2)
  })

  it('41. selling to zero leaves quantity 0 and keeps avg for audit', () => {
    const p = pf({ holdings: { X: { quantity: 10, avgBuyPrice: '1000' } } })
    const r = applyFill(order({ symbol: 'X', side: 'SELL', quantity: 10, price: '1000' }), p, 10, '1100', computeCharges('SELL', 10, '1100'))
    expect(r.holding!.quantity).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// 9. VALIDATION EDGE CASES
// ---------------------------------------------------------------------------
describe('order validation', () => {
  it('42. rejects fractional/zero/negative quantity', () => {
    for (const q of [0, -1, 2.5]) {
      const v = validateOrderDraft({ symbol: 'X', side: 'BUY', type: 'MARKET', quantity: q }, {
        quote: fresh('X', 100), portfolio: pf(), marketOpen: true, now: NOW,
      })
      expect(v.ok).toBe(false)
    }
  })

  it('43. rejects LIMIT without price, SL without trigger', () => {
    const v1 = validateOrderDraft({ symbol: 'X', side: 'BUY', type: 'LIMIT', quantity: 1 }, { quote: null, portfolio: pf(), marketOpen: true, now: NOW })
    expect(v1.ok).toBe(false)
    const v2 = validateOrderDraft({ symbol: 'X', side: 'BUY', type: 'SL_M', quantity: 1, price: null }, { quote: null, portfolio: pf(), marketOpen: true, now: NOW })
    expect(v2.ok).toBe(false)
  })

  it('44. MARKET validation fails on stale quote during market hours', () => {
    const v = validateOrderDraft({ symbol: 'X', side: 'BUY', type: 'MARKET', quantity: 1 }, {
      quote: fresh('X', 100, 9999), portfolio: pf(), marketOpen: true, now: NOW,
    })
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.code).toBe('PRICE_STALE')
  })

  it('45. valid BUY passes and returns exact charge estimate', () => {
    const v = validateOrderDraft({ symbol: 'X', side: 'BUY', type: 'MARKET', quantity: 10 }, {
      quote: fresh('X', 1000), portfolio: pf(), marketOpen: true, now: NOW,
    })
    expect(v.ok).toBe(true)
    if (v.ok) {
      expect(v.estimatedCharges.total).toBe(computeCharges('BUY', 10, 1000).total)
      expect(Number(v.estimatedCost)).toBeGreaterThan(10000)
    }
  })
})

// ---------------------------------------------------------------------------
// 10. DECIMAL PRECISION
// ---------------------------------------------------------------------------
describe('decimal precision (never float)', () => {
  it('46. 0.1 + 0.2 === 0.3 exactly through the engine money path', () => {
    expect(dec('0.1').plus('0.2').toFixed(1)).toBe('0.3')
  })

  it('47. charge rounding is deterministic to 2dp', () => {
    const a = computeCharges('BUY', 13, '1234.567')
    const b = computeCharges('BUY', 13, '1234.567')
    expect(a.total).toBe(b.total)
    expect(a.total.split('.')[1]).toHaveLength(2)
  })
})

// ---------------------------------------------------------------------------
// 11. PORTFOLIO VALUATION
// ---------------------------------------------------------------------------
describe('valuePortfolio', () => {
  it('48. values holdings at live LTP with cash, computing P&L correctly', () => {
    const v = valuePortfolio(
      {
        cash: '100000',
        realizedPnl: '500',
        holdings: { X: { quantity: 10, avgBuyPrice: '1000' }, Y: { quantity: 5, avgBuyPrice: '2000' } },
        prices: { X: '1100', Y: '1900' },
      },
      { X: '1050', Y: '1950' }
    )
    expect(v.invested).toBe('20000.00')
    expect(v.currentValue).toBe('20500.00') // 10×1100 + 5×1900
    expect(v.totalValue).toBe('120500.00')
    expect(v.unrealizedPnl).toBe('500.00')
    expect(v.dayPnl).toBe('250.00') // 10×50 + 5×(-50)
  })

  it('49. missing LTP falls back to cost and flags the symbol (never invents)', () => {
    const v = valuePortfolio(
      { cash: '0', realizedPnl: '0', holdings: { X: { quantity: 10, avgBuyPrice: '1000' } }, prices: {} },
      {}
    )
    expect(v.currentValue).toBe('10000.00')
    expect(v.missingPrices).toContain('X')
  })
})
