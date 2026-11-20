/**
 * TradeSim Pro — Matching Engine (PURE MODULE)
 *
 * This package is framework-independent and side-effect free:
 *   - NO database access, NO network calls, NO clock reads, NO globals.
 *   - Prices, cash and holdings are INJECTED as inputs.
 *   - All monetary math uses decimal.js (exact decimals — never float).
 *
 * The service layer (mini-services/trading-engine) feeds live quotes in and
 * applies the returned drafts inside a single Prisma transaction.
 */
import Decimal from 'decimal.js'

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP })

export type D = Decimal
export type Numeric = number | string | Decimal

export const dec = (x: Numeric): Decimal => new Decimal(x)

// ---------------------------------------------------------------------------
// Domain types
// ---------------------------------------------------------------------------

export type OrderSide = 'BUY' | 'SELL'
export type OrderType = 'MARKET' | 'LIMIT' | 'SL' | 'SL_M'
export type OrderStatus =
  | 'PENDING'
  | 'QUEUED'
  | 'OPEN'
  | 'PARTIALLY_FILLED'
  | 'FILLED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'EXPIRED'

/** A live quote as validated by the ingest service. */
export interface QuoteSnapshot {
  symbol: string
  ltp: Numeric
  /** provider-side timestamp (ms epoch) */
  ts: number
  /** server receive time (ms epoch) */
  receivedAt: number
  source: string
}

/** Engine-side view of an order (mapped from the DB row). */
export interface EngineOrder {
  id: string
  symbol: string
  side: OrderSide
  type: OrderType
  quantity: number
  filledQuantity: number
  /** limit price (LIMIT / SL) */
  price: Numeric | null
  /** stop trigger (SL / SL_M) */
  triggerPrice: Numeric | null
  status: OrderStatus
  /** SL/SL-M activation state */
  isActivated: boolean
  /** cumulative charges so far (string decimal) */
  totalCharges: Numeric
  /** VWAP of fills so far */
  avgFillPrice: Numeric | null
}

export interface HoldingState {
  quantity: number
  avgBuyPrice: Numeric
}

export interface PortfolioState {
  cash: Numeric
  realizedPnl: Numeric
  holdings: Record<string, HoldingState>
}

export interface ChargeBreakdown {
  brokerage: string
  stt: string
  txn: string
  sebi: string
  gst: string
  stamp: string
  total: string
}

export type LedgerType = 'CASH_DEBIT' | 'CASH_CREDIT' | 'HOLDING_BUY' | 'HOLDING_SELL' | 'CHARGE'

export interface LedgerDraft {
  type: LedgerType
  amount: string
  description: string
}

export interface TradeDraft {
  quantity: number
  price: string
  charges: string
  chargesBreakdown: ChargeBreakdown
  realizedPnl: string
  side: OrderSide
  symbol: string
}

export interface ProcessResult {
  orderAfter: EngineOrder
  trade: TradeDraft | null
  portfolioAfter: PortfolioState
  holdingAfter: HoldingState | null
  ledger: LedgerDraft[]
  notes: EngineNote[]
}

export interface EngineNote {
  code:
    | 'NO_FILL'
    | 'FILLED'
    | 'PARTIAL_FILL'
    | 'ACTIVATED'
    | 'INSUFFICIENT_FUNDS'
    | 'INSUFFICIENT_HOLDINGS'
    | 'STALE_QUOTE'
    | 'CHUNK_REDUCED_BY_CASH'
    | 'REJECTED'
  message: string
}

// ---------------------------------------------------------------------------
// Charges — realistic Indian schedule (per user spec + NSE reality)
// ---------------------------------------------------------------------------

export const CHARGES_CONFIG = {
  /** brokerage % of trade value (user spec) */
  brokerageRate: dec('0.001'),
  brokerageMin: dec(5),
  /** STT on delivery: 0.1% sell side */
  sttRate: dec('0.001'),
  /** NSE exchange transaction charge */
  txnRate: dec('0.0000297'),
  /** SEBI turnover fee: ₹10 per crore */
  sebiRate: dec('0.000001'),
  /** GST on (brokerage + txn + sebi) */
  gstRate: dec('0.18'),
  /** stamp duty on buy side */
  stampRate: dec('0.00015'),
}

export function computeCharges(side: OrderSide, quantity: number, price: Numeric): ChargeBreakdown {
  const value = dec(quantity).times(dec(price))
  const brokerage = Decimal.max(value.times(CHARGES_CONFIG.brokerageRate), CHARGES_CONFIG.brokerageMin).toDecimalPlaces(2)
  const stt = side === 'SELL' ? value.times(CHARGES_CONFIG.sttRate).toDecimalPlaces(2) : dec(0)
  const txn = value.times(CHARGES_CONFIG.txnRate).toDecimalPlaces(2)
  const sebi = value.times(CHARGES_CONFIG.sebiRate).toDecimalPlaces(2)
  const gst = brokerage.plus(txn).plus(sebi).times(CHARGES_CONFIG.gstRate).toDecimalPlaces(2)
  const stamp = side === 'BUY' ? value.times(CHARGES_CONFIG.stampRate).toDecimalPlaces(2) : dec(0)
  const total = brokerage.plus(stt).plus(txn).plus(sebi).plus(gst).plus(stamp)
  return {
    brokerage: brokerage.toFixed(2),
    stt: stt.toFixed(2),
    txn: txn.toFixed(2),
    sebi: sebi.toFixed(2),
    gst: gst.toFixed(2),
    stamp: stamp.toFixed(2),
    total: total.toFixed(2),
  }
}

/** Total cost of buying `quantity` at `price` (value + charges) — exact. */
export function buyCost(quantity: number, price: Numeric, charges: ChargeBreakdown): Decimal {
  return dec(quantity).times(dec(price)).plus(dec(charges.total))
}

// ---------------------------------------------------------------------------
// Quote freshness — the provenance guard for execution
// ---------------------------------------------------------------------------

export function isQuoteFresh(quote: QuoteSnapshot, now: number, maxAgeMs = 5000): boolean {
  const asOf = Math.max(quote.ts, quote.receivedAt)
  return now - asOf <= maxAgeMs
}

// ---------------------------------------------------------------------------
// Fill evaluation (per tick) — the heart of the matching logic
// ---------------------------------------------------------------------------

export interface EvaluateOptions {
  now: number
  maxQuoteAgeMs?: number
  /** fraction of remaining qty a LIMIT-class order fills per condition-touch */
  fillFraction?: number
}

export interface FillEvaluation {
  /** did the stop just activate this tick */
  activated: boolean
  /** quantity fillable NOW (0 = none) */
  fillQty: number
  /** price this fill executes at */
  fillPrice: Decimal | null
  /** execution refusal for immediate-execution orders */
  rejectReason?: 'STALE_QUOTE'
  noFillReason?: string
}

/**
 * Pure evaluation of one order against one live tick.
 * Rules (see System Design §5):
 *   MARKET    → fill at LTP immediately (quote must be fresh)
 *   LIMIT BUY → fillable when LTP ≤ limit
 *   LIMIT SELL→ fillable when LTP ≥ limit
 *   SL BUY    → activates at LTP ≥ trigger, then behaves as LIMIT BUY
 *   SL SELL   → activates at LTP ≤ trigger, then behaves as LIMIT SELL
 *   SL_M      → activates on trigger cross, fills at market
 * LIMIT-class fills are chunked (fillFraction of remaining per touch).
 */
export function evaluateTick(order: EngineOrder, quote: QuoteSnapshot, opts: EvaluateOptions): FillEvaluation {
  const { now } = opts
  const maxAgeMs = opts.maxQuoteAgeMs ?? 5000
  const fillFraction = opts.fillFraction ?? 0.5
  const ltp = dec(quote.ltp)
  const remaining = order.quantity - order.filledQuantity
  if (remaining <= 0) return { activated: false, fillQty: 0, fillPrice: null, noFillReason: 'ALREADY_FILLED' }

  const fresh = isQuoteFresh(quote, now, maxAgeMs)

  // --- Stop activation -----------------------------------------------------
  let activated = false
  let isActivated = order.isActivated
  if ((order.type === 'SL' || order.type === 'SL_M') && !isActivated) {
    const trigger = dec(order.triggerPrice!)
    const crossed = order.side === 'BUY' ? ltp.gte(trigger) : ltp.lte(trigger)
    if (crossed) {
      isActivated = true
      activated = true
    } else {
      return { activated: false, fillQty: 0, fillPrice: null, noFillReason: 'TRIGGER_NOT_CROSSED' }
    }
  }

  // --- MARKET & SL_M: immediate execution, requires a fresh quote ----------
  if (order.type === 'MARKET' || order.type === 'SL_M') {
    if (!fresh) return { activated, fillQty: 0, fillPrice: null, rejectReason: 'STALE_QUOTE', noFillReason: 'STALE_QUOTE' }
    return { activated, fillQty: remaining, fillPrice: ltp, noFillReason: undefined }
  }

  // --- LIMIT-class: condition + chunking ------------------------------------
  const limit = dec(order.price!)
  let conditionMet: boolean
  if (order.side === 'BUY') conditionMet = ltp.lte(limit)
  else conditionMet = ltp.gte(limit)
  if (!conditionMet) {
    return { activated, fillQty: 0, fillPrice: null, noFillReason: isActivated ? 'LIMIT_CONDITION_NOT_MET' : 'LIMIT_CONDITION_NOT_MET' }
  }
  const chunk = Math.max(1, Math.ceil(order.quantity * Math.min(1, Math.max(0.01, fillFraction))))
  const fillQty = Math.min(remaining, chunk)
  return { activated, fillQty, fillPrice: ltp }
}

// ---------------------------------------------------------------------------
// Cash-constrained quantity (BUY) — binary search with exact charge math
// ---------------------------------------------------------------------------

/** Max integral quantity buyable with `cash` at `price` including charges. */
export function maxAffordableQuantity(cash: Numeric, price: Numeric, cap: number): number {
  const c = dec(cash)
  const p = dec(price)
  let lo = 0
  let hi = Math.max(0, cap)
  while (lo < hi) {
    const mid = Math.ceil((lo + hi + 1) / 2)
    const cost = buyCost(mid, p, computeCharges('BUY', mid, p))
    if (cost.lte(c)) lo = mid
    else hi = mid - 1
  }
  return lo
}

// ---------------------------------------------------------------------------
// Order validation (placement time)
// ---------------------------------------------------------------------------

export interface OrderDraft {
  symbol: string
  side: OrderSide
  type: OrderType
  quantity: number
  price?: Numeric | null
  triggerPrice?: Numeric | null
}

export interface ValidationContext {
  /** live quote (required for MARKET) */
  quote: QuoteSnapshot | null
  portfolio: PortfolioState
  /** quantity already reserved by other OPEN/PARTIAL SELL orders for symbol */
  reservedSellQty?: number
  marketOpen: boolean
  now: number
  maxQuoteAgeMs?: number
  /** initial virtual capital — used to cap absurd order values */
  /** (not a data check; cash check below is the real guard) */
}

export type ValidationResult =
  | { ok: true; estimatedCharges: ChargeBreakdown; estimatedCost: string; referencePrice: string }
  | { ok: false; code: string; message: string }

export function validateOrderDraft(draft: OrderDraft, ctx: ValidationContext): ValidationResult {
  const qty = draft.quantity
  if (!Number.isInteger(qty) || qty < 1) return { ok: false, code: 'INVALID_QUANTITY', message: 'Quantity must be a whole number ≥ 1' }
  if (!draft.symbol || typeof draft.symbol !== 'string') return { ok: false, code: 'INVALID_SYMBOL', message: 'Symbol is required' }

  if (draft.type === 'LIMIT' || draft.type === 'SL') {
    if (draft.price == null || dec(draft.price).lte(0)) return { ok: false, code: 'INVALID_PRICE', message: 'Limit price must be > 0' }
  }
  if (draft.type === 'SL' || draft.type === 'SL_M') {
    if (draft.triggerPrice == null || dec(draft.triggerPrice).lte(0))
      return { ok: false, code: 'INVALID_TRIGGER', message: 'Trigger price must be > 0' }
  }

  // MARKET orders need a fresh live quote (unless market closed → QUEUED, checked by caller)
  let referencePrice: Decimal
  if (draft.type === 'MARKET') {
    if (!ctx.marketOpen) {
      // allowed — the service will queue it for the next session
      if (!ctx.quote) return { ok: false, code: 'NO_QUOTE', message: 'No quote available for symbol' }
      referencePrice = dec(ctx.quote.ltp)
    } else {
      if (!ctx.quote) return { ok: false, code: 'NO_QUOTE', message: 'No live quote available for symbol' }
      const fresh = isQuoteFresh(ctx.quote, ctx.now, ctx.maxQuoteAgeMs ?? 5000)
      if (!fresh) return { ok: false, code: 'PRICE_STALE', message: 'Live price is stale — try again in a moment' }
      referencePrice = dec(ctx.quote.ltp)
    }
  } else {
    referencePrice = draft.type === 'SL' ? dec(draft.price!) : (draft.price != null ? dec(draft.price) : dec(ctx.quote?.ltp ?? 0))
    if (referencePrice.lte(0)) return { ok: false, code: 'INVALID_PRICE', message: 'A valid limit price is required' }
  }

  const holding = ctx.portfolio.holdings[draft.symbol]
  if (draft.side === 'SELL') {
    const held = holding ? holding.quantity : 0
    const reserved = ctx.reservedSellQty ?? 0
    const available = held - reserved
    if (qty > available) {
      return {
        ok: false,
        code: 'INSUFFICIENT_HOLDINGS',
        message: `Short selling is not allowed. You hold ${held} (reserved ${reserved}) of ${draft.symbol}; tried to sell ${qty}.`,
      }
    }
  } else {
    const charges = computeCharges('BUY', qty, referencePrice)
    const cost = buyCost(qty, referencePrice, charges)
    const cash = dec(ctx.portfolio.cash)
    if (cost.gt(cash)) {
      return {
        ok: false,
        code: 'INSUFFICIENT_FUNDS',
        message: `Insufficient virtual cash: need ₹${cost.toDecimalPlaces(2).toFixed(2)} (incl. charges), available ₹${cash.toDecimalPlaces(2).toFixed(2)}`,
      }
    }
    return { ok: true, estimatedCharges: charges, estimatedCost: cost.toFixed(2), referencePrice: referencePrice.toFixed(2) }
  }

  const charges = computeCharges('SELL', qty, referencePrice)
  const net = dec(qty).times(referencePrice).minus(dec(charges.total))
  return { ok: true, estimatedCharges: charges, estimatedCost: net.toFixed(2), referencePrice: referencePrice.toFixed(2) }
}

// ---------------------------------------------------------------------------
// Fill application (pure state transition)
// ---------------------------------------------------------------------------

function weightedAvg(oldQty: number, oldAvg: Numeric, addQty: number, addPrice: Numeric): Decimal {
  return dec(oldQty).times(dec(oldAvg)).plus(dec(addQty).times(dec(addPrice))).dividedBy(dec(oldQty + addQty))
}

/**
 * Apply a fill of `qty` at `price` to the portfolio. PURE: returns new state + drafts.
 */
export function applyFill(
  order: EngineOrder,
  portfolio: PortfolioState,
  fillQty: number,
  fillPrice: Numeric,
  charges: ChargeBreakdown
): { order: EngineOrder; portfolio: PortfolioState; holding: HoldingState | null; ledger: LedgerDraft[]; trade: TradeDraft } {
  if (fillQty <= 0) throw new Error('fillQty must be > 0')
  const price = dec(fillPrice)
  const value = dec(fillQty).times(price)
  const chargesTotal = dec(charges.total)

  const holdings = { ...portfolio.holdings }
  let holding = holdings[order.symbol] ? { ...holdings[order.symbol] } : { quantity: 0, avgBuyPrice: dec(0) }
  let cash = dec(portfolio.cash)
  let realizedPnl = dec(portfolio.realizedPnl)
  const ledger: LedgerDraft[] = []
  let tradeRealizedPnl = dec(0)

  if (order.side === 'BUY') {
    cash = cash.minus(value).minus(chargesTotal)
    const newAvg = holding.quantity > 0 ? weightedAvg(holding.quantity, holding.avgBuyPrice, fillQty, price) : price
    ledger.push(
      { type: 'CASH_DEBIT', amount: value.plus(chargesTotal).toFixed(2), description: `BUY ${fillQty} ${order.symbol} @ ${price.toFixed(2)} incl. charges` },
      { type: 'HOLDING_BUY', amount: value.toFixed(2), description: `Holding credit ${fillQty} ${order.symbol} @ ${price.toFixed(2)}` }
    )
    pushChargeLedger(ledger, charges)
    holding = { quantity: holding.quantity + fillQty, avgBuyPrice: newAvg }
  } else {
    cash = cash.plus(value).minus(chargesTotal)
    tradeRealizedPnl = price.minus(dec(holding.avgBuyPrice)).times(fillQty).minus(chargesTotal)
    realizedPnl = realizedPnl.plus(tradeRealizedPnl)
    ledger.push(
      { type: 'HOLDING_SELL', amount: value.toFixed(2), description: `Holding debit ${fillQty} ${order.symbol} @ ${price.toFixed(2)}` },
      { type: 'CASH_CREDIT', amount: value.minus(chargesTotal).toFixed(2), description: `SELL ${fillQty} ${order.symbol} @ ${price.toFixed(2)} net of charges` }
    )
    pushChargeLedger(ledger, charges)
    holding = { quantity: Math.max(0, holding.quantity - fillQty), avgBuyPrice: holding.avgBuyPrice }
  }

  holdings[order.symbol] = holding

  // order bookkeeping
  const newFilled = order.filledQuantity + fillQty
  const prevFillValue = dec(order.avgFillPrice ?? 0).times(order.filledQuantity)
  const avgFillPrice = prevFillValue.plus(price.times(fillQty)).dividedBy(newFilled)
  const orderAfter: EngineOrder = {
    ...order,
    filledQuantity: newFilled,
    avgFillPrice: avgFillPrice.toDecimalPlaces(4),
    totalCharges: dec(order.totalCharges).plus(chargesTotal),
    status: newFilled >= order.quantity ? 'FILLED' : 'PARTIALLY_FILLED',
  }

  const trade: TradeDraft = {
    quantity: fillQty,
    price: price.toFixed(2),
    charges: charges.total,
    chargesBreakdown: charges,
    realizedPnl: tradeRealizedPnl.toDecimalPlaces(2).toFixed(2),
    side: order.side,
    symbol: order.symbol,
  }

  return {
    order: orderAfter,
    portfolio: { cash: cash.toDecimalPlaces(2), realizedPnl: realizedPnl.toDecimalPlaces(2), holdings },
    holding,
    ledger,
    trade,
  }
}

function pushChargeLedger(ledger: LedgerDraft[], charges: ChargeBreakdown) {
  const items: Array<[string, string]> = [
    ['brokerage', charges.brokerage],
    ['stt', charges.stt],
    ['txn', charges.txn],
    ['sebi', charges.sebi],
    ['gst', charges.gst],
    ['stamp', charges.stamp],
  ]
  for (const [name, amt] of items) {
    if (dec(amt).gt(0)) ledger.push({ type: 'CHARGE', amount: amt, description: `Charge: ${name}` })
  }
}

// ---------------------------------------------------------------------------
// High-level per-tick processing (pure) — used by the matching worker
// ---------------------------------------------------------------------------

/** ProcessOptions mirrors EvaluateOptions (chunking + staleness knobs). */
export type ProcessOptions = EvaluateOptions

/**
 * Process one order against one live tick. Returns the new order/portfolio
 * state plus a trade draft when a fill occurred. PURE.
 */
export function processOrderTick(
  order: EngineOrder,
  portfolio: PortfolioState,
  quote: QuoteSnapshot,
  opts: ProcessOptions
): ProcessResult {
  const evaluation = evaluateTick(order, quote, opts)
  const notes: EngineNote[] = []
  let orderAfter: EngineOrder = { ...order }

  if (evaluation.activated) {
    orderAfter = { ...orderAfter, isActivated: true }
    notes.push({ code: 'ACTIVATED', message: `Stop triggered at ${dec(quote.ltp).toFixed(2)}` })
  }

  if (evaluation.rejectReason === 'STALE_QUOTE') {
    if (order.type === 'MARKET' && order.status === 'PENDING') {
      notes.push({ code: 'REJECTED', message: 'Live price stale — order rejected' })
      return {
        orderAfter: { ...orderAfter, status: 'REJECTED' },
        trade: null,
        portfolioAfter: portfolio,
        holdingAfter: null,
        ledger: [],
        notes,
      }
    }
    notes.push({ code: 'STALE_QUOTE', message: 'Quote stale — skipped this tick' })
    return { orderAfter, trade: null, portfolioAfter: portfolio, holdingAfter: null, ledger: [], notes }
  }

  if (evaluation.fillQty <= 0 || evaluation.fillPrice == null) {
    notes.push({ code: 'NO_FILL', message: evaluation.noFillReason ?? 'No fill' })
    return { orderAfter, trade: null, portfolioAfter: portfolio, holdingAfter: null, ledger: [], notes }
  }

  let fillQty = evaluation.fillQty
  const fillPrice = evaluation.fillPrice

  // --- SELL: cannot exceed holdings (incl. other orders' reservations happen at placement;
  //     here we guard against direct over-sell) ------------------------------
  if (order.side === 'SELL') {
    const held = portfolio.holdings[order.symbol]?.quantity ?? 0
    if (held <= 0) {
      notes.push({ code: 'INSUFFICIENT_HOLDINGS', message: 'No holdings to sell' })
      return {
        orderAfter: { ...orderAfter, status: 'REJECTED' },
        trade: null,
        portfolioAfter: portfolio,
        holdingAfter: null,
        ledger: [],
        notes,
      }
    }
    if (fillQty > held) {
      fillQty = held
      notes.push({ code: 'INSUFFICIENT_HOLDINGS', message: `Fill reduced to held quantity ${held}` })
    }
  }

  // --- BUY: cash constraint -------------------------------------------------
  if (order.side === 'BUY') {
    const affordable = maxAffordableQuantity(dec(portfolio.cash), fillPrice, fillQty)
    if (affordable <= 0) {
      if (order.type === 'MARKET' && order.status === 'PENDING') {
        notes.push({ code: 'REJECTED', message: 'Insufficient funds at execution' })
        return {
          orderAfter: { ...orderAfter, status: 'REJECTED' },
          trade: null,
          portfolioAfter: portfolio,
          holdingAfter: null,
          ledger: [],
          notes,
        }
      }
      notes.push({ code: 'INSUFFICIENT_FUNDS', message: 'Insufficient cash for chunk — waiting' })
      return { orderAfter, trade: null, portfolioAfter: portfolio, holdingAfter: null, ledger: [], notes }
    }
    if (affordable < fillQty) {
      notes.push({ code: 'CHUNK_REDUCED_BY_CASH', message: `Chunk reduced ${fillQty} → ${affordable} (cash constraint)` })
      fillQty = affordable
    }
  }

  // --- charges + apply -------------------------------------------------------
  const charges = computeCharges(order.side, fillQty, fillPrice)
  const result = applyFill(orderAfter, portfolio, fillQty, fillPrice, charges)
  notes.push({
    code: result.order.status === 'FILLED' ? 'FILLED' : 'PARTIAL_FILL',
    message: `${order.side} ${fillQty} ${order.symbol} @ ${fillPrice.toFixed(2)}`,
  })
  return {
    orderAfter: result.order,
    trade: result.trade,
    portfolioAfter: result.portfolio,
    holdingAfter: result.holding,
    ledger: result.ledger,
    notes,
  }
}

// ---------------------------------------------------------------------------
// Expiry — DAY orders expire at market close
// ---------------------------------------------------------------------------

export function shouldExpire(order: EngineOrder): boolean {
  const openish = order.status === 'OPEN' || order.status === 'PARTIALLY_FILLED'
  return openish && order.filledQuantity < order.quantity
}

// ---------------------------------------------------------------------------
// Portfolio valuation (live) — used by the snapshot worker & API
// ---------------------------------------------------------------------------

export interface ValuationInput {
  cash: Numeric
  realizedPnl: Numeric
  holdings: Record<string, HoldingState>
  /** symbol → LTP (missing LTP falls back to avg cost — noted, never invented) */
  prices: Record<string, Numeric>
}

export interface Valuation {
  invested: string
  currentValue: string
  totalValue: string
  unrealizedPnl: string
  totalPnl: string
  dayPnl: string
  missingPrices: string[]
}

export function valuePortfolio(input: ValuationInput, prevCloses: Record<string, Numeric>): Valuation {
  let invested = dec(0)
  let current = dec(0)
  let dayPnl = dec(0)
  const missing: string[] = []
  for (const [symbol, h] of Object.entries(input.holdings)) {
    if (h.quantity <= 0) continue
    const cost = dec(h.quantity).times(dec(h.avgBuyPrice))
    invested = invested.plus(cost)
    const ltp = input.prices[symbol]
    if (ltp != null) {
      current = current.plus(dec(h.quantity).times(dec(ltp)))
      const prevClose = prevCloses[symbol]
      if (prevClose != null) dayPnl = dayPnl.plus(dec(h.quantity).times(dec(ltp).minus(dec(prevClose))))
    } else {
      // fallback to cost — flagged so the caller can show a STALE badge
      current = current.plus(cost)
      missing.push(symbol)
    }
  }
  const cash = dec(input.cash)
  const totalValue = current.plus(cash)
  const unrealized = current.minus(invested)
  const totalPnl = totalValue.minus(cash).minus(invested).plus(dec(input.realizedPnl))
  return {
    invested: invested.toFixed(2),
    currentValue: current.toFixed(2),
    totalValue: totalValue.toFixed(2),
    unrealizedPnl: unrealized.toFixed(2),
    totalPnl: totalPnl.toDecimalPlaces(2).toFixed(2),
    dayPnl: dayPnl.toDecimalPlaces(2).toFixed(2),
    missingPrices: missing,
  }
}
