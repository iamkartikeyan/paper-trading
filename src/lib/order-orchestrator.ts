'use client'

/**
 * Order Orchestrator — advanced order types (GTT, Iceberg, Bracket, Cover)
 * executed on top of the real /api/orders engine.
 *
 * The matching engine accepts MARKET / LIMIT / SL / SL-M. This module adds the
 * multi-order varieties real brokers offer by orchestrating sequences of real
 * engine orders:
 *
 *  - GTT   : trigger monitor on live ticks → places a real LIMIT/MARKET order
 *            when LTP crosses the trigger. Optional OCO (target + stop-loss).
 *  - ICEBERG: total quantity split into slices; each slice is a real order,
 *            the next slice fires only after the previous one fills.
 *  - BRACKET: entry order → on fill, two protective legs (target LIMIT +
 *            stop-loss SL-M) become live; whichever fills cancels the other.
 *  - COVER : entry order → on fill, one stop-loss leg protects the position.
 *
 * State persists in localStorage and survives reloads; the tick loop resumes
 * automatically. Every child order uses a fresh Idempotency-Key.
 */
import { api, genIdempotencyKey } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { toast } from 'sonner'

const STORE_KEY = 'ts-orchestrations-v1'

export type OrchestrationKind = 'GTT' | 'ICEBERG' | 'BRACKET' | 'COVER'
export type OrchestrationStatus =
  | 'PENDING_ENTRY'   // entry order working (limit pending / queued AMO)
  | 'ARMED'           // GTT waiting for trigger
  | 'ENTRY_FILLED'    // legs being placed
  | 'OCO_ACTIVE'      // bracket legs live
  | 'RUNNING'         // iceberg between slices
  | 'COMPLETED'
  | 'CANCELLED'
  | 'FAILED'

export interface Orchestration {
  id: string
  kind: OrchestrationKind
  status: OrchestrationStatus
  createdAt: number
  updatedAt: number
  symbol: string
  side: 'BUY' | 'SELL'
  quantity: number
  // entry
  entryType: 'MARKET' | 'LIMIT'
  entryLimit?: number
  entryOrderId?: string
  avgEntry?: number
  // GTT
  trigger?: number
  gttLimit?: number | null   // null → fires as MARKET
  ocoTarget?: number | null
  ocoStoploss?: number | null
  // iceberg
  sliceQty?: number
  slicesFilled?: number
  slicesDone?: number
  nextSliceAt?: number
  // legs
  targetOrderId?: string
  stopOrderId?: string
  targetPrice?: number
  stopPrice?: number
  // outcome
  exitPrice?: number
  pnl?: number
  note?: string
}

type Store = { items: Orchestration[] }

function load(): Store {
  if (typeof window === 'undefined') return { items: [] }
  try {
    const raw = window.localStorage.getItem(STORE_KEY)
    if (!raw) return { items: [] }
    const parsed = JSON.parse(raw) as Store
    return { items: Array.isArray(parsed.items) ? parsed.items : [] }
  } catch {
    return { items: [] }
  }
}

function save(items: Orchestration[]) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(STORE_KEY, JSON.stringify({ items } satisfies Store))
  window.dispatchEvent(new CustomEvent('orchestration-update'))
}

function mutate(id: string, patch: Partial<Orchestration>) {
  const items = load().items.map(o => (o.id === id ? { ...o, ...patch, updatedAt: Date.now() } : o))
  save(items)
}

function emitToast(o: Orchestration, message: string) {
  toast.info(message, { description: `${o.kind} · ${o.symbol}` })
}

// ---------------------------------------------------------------------------
// engine order helpers
// ---------------------------------------------------------------------------

async function placeOrder(body: {
  symbol: string
  side: 'BUY' | 'SELL'
  type: 'MARKET' | 'LIMIT' | 'SL' | 'SL_M'
  quantity: number
  price?: number
  triggerPrice?: number
}): Promise<any> {
  return api<{ order: any }>('/api/orders', {
    method: 'POST',
    idempotencyKey: genIdempotencyKey(),
    body: JSON.stringify(body),
  }).then(r => r.order)
}

async function cancelOrder(id: string): Promise<boolean> {
  try {
    await api(`/api/orders/${id}/cancel`, { method: 'POST' })
    return true
  } catch {
    return false
  }
}

async function orderStatus(id: string): Promise<any | null> {
  try {
    const res = await api<{ order: any }>(`/api/orders/${id}`)
    return res.order ?? null
  } catch {
    return null
  }
}

const TERMINAL = new Set(['FILLED', 'CANCELLED', 'REJECTED', 'EXPIRED'])

// ---------------------------------------------------------------------------
// tick loop
// ---------------------------------------------------------------------------

let started = false

export function ensureOrchestrator() {
  if (started || typeof window === 'undefined') return
  started = true
  setInterval(tick, 2500)
  window.addEventListener('online', tick)
  // resume: recover entry orders placed before reload
  for (const o of load().items) {
    if (o.entryOrderId && o.status === 'PENDING_ENTRY') void pollEntry(o.id)
  }
}

function ltp(symbol: string): number | null {
  const t = useLiveStore.getState().quotes[symbol]
  return t ? Number(t.ltp) : null
}

async function tick() {
  if (typeof document !== 'undefined' && document.hidden) return // pause in background tab
  const items = load().items
  for (const o of items) {
    if (o.status === 'COMPLETED' || o.status === 'CANCELLED' || o.status === 'FAILED') continue
    try {
      if (o.status === 'PENDING_ENTRY') await pollEntry(o.id)
      else if (o.status === 'ARMED') await pollGtt(o.id)
      else if (o.status === 'OCO_ACTIVE') await pollOco(o.id)
      else if (o.status === 'RUNNING') await pollIceberg(o.id)
    } catch {
      /* transient network failure — retry next tick */
    }
  }
}

// --- entry polling (bracket / cover / iceberg) -------------------------------

async function pollEntry(id: string) {
  const o = load().items.find(x => x.id === id)
  if (!o?.entryOrderId) return
  const ord = await orderStatus(o.entryOrderId)
  if (!ord) return
  if (ord.status === 'FILLED') {
    const avg = Number(ord.avgFillPrice ?? 0) || undefined
    if (o.kind === 'ICEBERG') {
      mutate(id, { status: 'RUNNING', avgEntry: avg, slicesDone: (o.slicesDone ?? 0) + 1, slicesFilled: (o.slicesFilled ?? 0) + Number(ord.filledQuantity ?? o.sliceQty ?? 0), nextSliceAt: Date.now() + 15000 })
      emitToast(o, `Iceberg slice 1 filled`)
    } else {
      await placeLegs(id, avg)
    }
  } else if (TERMINAL.has(ord.status)) {
    mutate(id, { status: 'FAILED', note: `Entry ${ord.status.toLowerCase()}` })
    emitToast(o, `Entry order was ${ord.status.toLowerCase()} — ${o.kind} cancelled`)
  }
}

async function placeLegs(id: string, avg?: number) {
  const o = load().items.find(x => x.id === id)
  if (!o) return
  const entry = avg ?? o.avgEntry ?? ltp(o.symbol) ?? 0
  if (!entry) return
  const exitSide = o.side === 'BUY' ? 'SELL' : 'BUY'
  const legs: Array<{ key: 'targetOrderId' | 'stopOrderId'; body: any }> = []
  if (o.kind === 'BRACKET' && o.targetPrice) {
    legs.push({ key: 'targetOrderId', body: { symbol: o.symbol, side: exitSide, type: 'LIMIT', quantity: o.quantity, price: o.targetPrice } })
  }
  if (o.stopPrice) {
    legs.push({ key: 'stopOrderId', body: { symbol: o.symbol, side: exitSide, type: 'SL_M', quantity: o.quantity, triggerPrice: o.stopPrice } })
  }
  const placed: Partial<Orchestration> = { status: o.kind === 'COVER' && !o.targetPrice ? 'OCO_ACTIVE' : 'OCO_ACTIVE', avgEntry: entry }
  let okAny = false
  for (const leg of legs) {
    try {
      const ord = await placeOrder(leg.body)
      placed[leg.key] = ord.id
      okAny = true
    } catch {
      /* leg placement failed — the other leg still protects */
    }
  }
  mutate(id, placed)
  if (okAny) emitToast(o, `Entry filled @ ₹${entry.toFixed(2)} — protective legs live`)
  else emitToast(o, `Entry filled but legs failed — monitor manually`)
}

// --- GTT ----------------------------------------------------------------------

async function pollGtt(id: string) {
  const o = load().items.find(x => x.id === id)
  if (!o || o.trigger == null) return
  const price = ltp(o.symbol)
  if (price == null) return
  const crossed = o.side === 'BUY' ? price <= o.trigger : price >= o.trigger
  if (!crossed) return
  try {
    const ord = await placeOrder({
      symbol: o.symbol,
      side: o.side,
      type: o.gttLimit ? 'LIMIT' : 'MARKET',
      quantity: o.quantity,
      price: o.gttLimit ?? undefined,
    })
    mutate(id, { status: 'PENDING_ENTRY', entryOrderId: ord.id, note: `Triggered @ ₹${price.toFixed(2)}` })
    emitToast(o, `GTT triggered — ${o.side} order placed @ ₹${price.toFixed(2)}`)
    void pollEntry(id)
  } catch (e) {
    mutate(id, { status: 'FAILED', note: (e as Error).message })
  }
}

// --- OCO legs ------------------------------------------------------------------

async function pollOco(id: string) {
  const o = load().items.find(x => x.id === id)
  if (!o) return
  const target = o.targetOrderId ? await orderStatus(o.targetOrderId) : null
  const stop = o.stopOrderId ? await orderStatus(o.stopOrderId) : null
  const filledTarget = target?.status === 'FILLED'
  const filledStop = stop?.status === 'REJECTED' || stop?.status === 'CANCELLED' ? false : stop?.status === 'FILLED'
  if (filledTarget || filledStop) {
    const filled = filledTarget ? target : stop
    const exitPrice = Number(filled.avgFillPrice ?? 0) || undefined
    const pnl = exitPrice && o.avgEntry ? (o.side === 'BUY' ? exitPrice - o.avgEntry : o.avgEntry - exitPrice) * o.quantity : undefined
    // cancel the sibling leg
    if (filledTarget && o.stopOrderId) void cancelOrder(o.stopOrderId)
    if (filledStop && o.targetOrderId) void cancelOrder(o.targetOrderId)
    mutate(id, { status: 'COMPLETED', exitPrice, pnl, note: filledTarget ? 'Target hit' : 'Stop-loss hit' })
    emitToast(o, filledTarget ? `Target hit — ${o.symbol} squared off` : `Stop-loss hit — ${o.symbol} squared off`)
  } else if (target && stop && TERMINAL.has(target.status) && TERMINAL.has(stop.status)) {
    mutate(id, { status: 'COMPLETED', note: 'Legs closed' })
  }
}

// --- iceberg -------------------------------------------------------------------

async function pollIceberg(id: string) {
  const o = load().items.find(x => x.id === id)
  if (!o) return
  const done = o.slicesDone ?? 0
  const totalSlices = Math.ceil(o.quantity / Math.max(1, o.sliceQty ?? o.quantity))
  if (done >= totalSlices) {
    mutate(id, { status: 'COMPLETED', note: `All ${totalSlices} slices filled` })
    emitToast(o, `Iceberg complete — ${o.quantity} shares executed`)
    return
  }
  if (o.nextSliceAt && Date.now() < o.nextSliceAt) return
  const remaining = o.quantity - (o.slicesFilled ?? 0)
  const slice = Math.min(o.sliceQty ?? remaining, remaining)
  try {
    const ord = await placeOrder({
      symbol: o.symbol,
      side: o.side,
      type: o.entryLimit ? 'LIMIT' : 'MARKET',
      quantity: slice,
      price: o.entryLimit ?? undefined,
    })
    mutate(id, { entryOrderId: ord.id, status: 'PENDING_ENTRY' })
  } catch (e) {
    mutate(id, { status: 'FAILED', note: (e as Error).message })
  }
}

// ---------------------------------------------------------------------------
// public API
// ---------------------------------------------------------------------------

export function listOrchestrations(): Orchestration[] {
  return load().items.sort((a, b) => b.createdAt - a.createdAt)
}

export function addOrchestration(input: {
  kind: OrchestrationKind
  symbol: string
  side: 'BUY' | 'SELL'
  quantity: number
  entryType?: 'MARKET' | 'LIMIT'
  entryLimit?: number
  trigger?: number
  gttLimit?: number | null
  targetPrice?: number | null
  stopPrice?: number | null
  sliceQty?: number
  note?: string
}): Orchestration {
  const o: Orchestration = {
    id: `orc-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    kind: input.kind,
    status: input.kind === 'GTT' ? 'ARMED' : 'PENDING_ENTRY',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    symbol: input.symbol,
    side: input.side,
    quantity: input.quantity,
    entryType: input.entryType ?? 'MARKET',
    entryLimit: input.entryLimit,
    trigger: input.trigger,
    gttLimit: input.gttLimit ?? null,
    ocoTarget: input.targetPrice ?? null,
    ocoStoploss: input.stopPrice ?? null,
    targetPrice: input.targetPrice ?? undefined,
    stopPrice: input.stopPrice ?? undefined,
    sliceQty: input.sliceQty,
    slicesDone: 0,
    slicesFilled: 0,
    note: input.note,
  }

  // fire the entry order immediately (bracket / cover / iceberg); GTT just arms
  if (o.kind !== 'GTT') {
    void (async () => {
      try {
        const ord = await placeOrder({
          symbol: o.symbol,
          side: o.side,
          type: o.entryType === 'LIMIT' ? 'LIMIT' : 'MARKET',
          quantity: o.kind === 'ICEBERG' ? Math.min(o.sliceQty ?? o.quantity, o.quantity) : o.quantity,
          price: o.entryLimit,
        })
        mutate(o.id, { entryOrderId: ord.id })
        if (ord.status === 'FILLED') void pollEntry(o.id)
      } catch (e) {
        mutate(o.id, { status: 'FAILED', note: (e as Error).message })
        toast.error((e as Error).message, { description: `${o.kind} · ${o.symbol}` })
      }
    })()
  } else {
    emitToast(o, `GTT armed — fires when LTP ${o.side === 'BUY' ? 'drops to' : 'rises to'} ₹${o.trigger}`)
  }

  const items = load().items
  save([o, ...items])
  ensureOrchestrator()
  return o
}

export function cancelOrchestration(id: string) {
  const o = load().items.find(x => x.id === id)
  if (!o) return
  if (o.entryOrderId) void cancelOrder(o.entryOrderId)
  if (o.targetOrderId) void cancelOrder(o.targetOrderId)
  if (o.stopOrderId) void cancelOrder(o.stopOrderId)
  mutate(id, { status: 'CANCELLED', note: 'Cancelled by user' })
}

export function removeOrchestration(id: string) {
  save(load().items.filter(o => o.id !== id))
}
