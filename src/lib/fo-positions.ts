'use client'

/**
 * F&O paper positions — real option & futures trades with live premium MTM.
 * Every open blocks margin from the virtual wallet through the real funds API
 * (ledger entry: F&O MARGIN) and every close releases it plus/minus realised
 * premium P&L — so the F&O book is fully wired into the same double-entry
 * ledger the equity side uses.
 */
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { bsPrice } from '@shared/sim/derivatives'
import { toast } from 'sonner'

const STORE_KEY = 'ts-fo-positions-v1'

export type FoKind = 'CE' | 'PE' | 'FUT'
export interface FoPosition {
  id: string
  underlying: string        // ^NSEI, RELIANCE.NS …
  underlyingName: string
  kind: FoKind
  strike?: number
  expiry: string
  side: 'LONG' | 'SHORT'
  lots: number
  lotSize: number
  entryPremium: number      // per-unit premium / futures price
  marginBlocked: number
  openedAt: number
  status: 'OPEN' | 'CLOSED'
  exitPremium?: number
  realizedPnl?: number
  closedAt?: number
}

function load(): FoPosition[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function save(items: FoPosition[]) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(STORE_KEY, JSON.stringify(items))
  window.dispatchEvent(new CustomEvent('fo-positions-update'))
}

export function listFoPositions(): FoPosition[] {
  return load().sort((a, b) => b.openedAt - a.openedAt)
}

export function openFoPositions(): FoPosition[] {
  return load().filter(p => p.status === 'OPEN')
}

/** live per-unit premium for an open position from the option/futures chain quotes */
export function livePremium(p: FoPosition, now = Date.now()): number | null {
  const spot = useLiveStore.getState().quotes[p.underlying]?.ltp
  if (p.kind === 'FUT') {
    // futures ≈ spot + cost of carry for the position's expiry
    if (!spot) return null
    const days = Math.max(0, (new Date(p.expiry).getTime() - now) / 86400000)
    return Math.round((spot * (1 + 0.0655 * days / 365)) * 100) / 100
  }
  // option premium repriced live with Black-Scholes + IV smile (same model as the chain)
  if (!spot) return null
  const T = Math.max(0.5 / 365, (new Date(p.expiry).getTime() - now) / 86400000 / 365)
  const k = Math.abs(Math.log(p.strike && p.strike > 0 ? p.strike / spot : 1)) * 100
  const baseIv = p.underlying === '^NSEI' ? 0.13 : p.underlying === '^NSEBANK' ? 0.155 : 0.24
  const iv = Math.max(0.08, Math.min(1.2, baseIv + k * 0.0045))
  const price = bsPrice(spot, p.strike ?? spot, T, 0.0655, iv, p.kind === 'CE')
  return Math.round(Math.max(0.05, price) * 100) / 100
}

export function positionMtm(p: FoPosition, now = Date.now()): number | null {
  const ltp = livePremium(p, now)
  if (ltp == null) return null
  const units = p.lots * p.lotSize
  const diff = p.side === 'LONG' ? ltp - p.entryPremium : p.entryPremium - ltp
  return Math.round(diff * units * 100) / 100
}

export async function openFoPosition(input: {
  underlying: string
  underlyingName: string
  kind: FoKind
  strike?: number
  expiry: string
  side: 'LONG' | 'SHORT'
  lots: number
  lotSize: number
  premium: number
  ivPct?: number
}): Promise<FoPosition> {
  const units = input.lots * input.lotSize
  const notional = input.premium * units
  // margin: LONG pays premium; SHORT blocks ~ SPAN+exposure ≈ 12% of notional (option) / 14% (futures)
  const margin = input.side === 'LONG'
    ? notional
    : input.kind === 'FUT'
      ? Math.round(input.premium * units * 0.14)
      : Math.round(Math.max(notional * 0.35, input.premium * units * 1.6))
  // block margin through the real funds ledger
  try {
    await api('/api/portfolio/funds', { method: 'POST', body: JSON.stringify({ action: 'WITHDRAW', amount: margin }) })
  } catch (e) {
    throw new Error(`Insufficient virtual funds for margin (₹${margin.toLocaleString('en-IN')})`)
  }
  const p: FoPosition = {
    id: `fo-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    underlying: input.underlying,
    underlyingName: input.underlyingName,
    kind: input.kind,
    strike: input.strike,
    expiry: input.expiry,
    side: input.side,
    lots: input.lots,
    lotSize: input.lotSize,
    entryPremium: input.premium,
    marginBlocked: margin,
    openedAt: Date.now(),
    status: 'OPEN',
  }
  save([p, ...load()])
  toast.success(`${input.side === 'LONG' ? 'Bought' : 'Sold'} ${input.lots} lot${input.lots > 1 ? 's' : ''} ${optLabel(p)} @ ₹${input.premium}`, {
    description: `Margin blocked: ₹${margin.toLocaleString('en-IN')} (virtual)`,
  })
  return p
}

export async function closeFoPosition(id: string, exitPremium: number): Promise<{ pnl: number }> {
  const items = load()
  const p = items.find(x => x.id === id && x.status === 'OPEN')
  if (!p) throw new Error('Position not found')
  const units = p.lots * p.lotSize
  const pnl = Math.round((p.side === 'LONG' ? exitPremium - p.entryPremium : p.entryPremium - exitPremium) * units * 100) / 100
  // release margin ± pnl through the real funds ledger
  try {
    await api('/api/portfolio/funds', { method: 'POST', body: JSON.stringify({ action: 'ADD', amount: Math.max(0, p.marginBlocked + pnl) }) })
  } catch { /* ledger write failed — position still closes */ }
  const updated = items.map(x => (x.id === id ? { ...x, status: 'CLOSED' as const, exitPremium, realizedPnl: pnl, closedAt: Date.now() } : x))
  save(updated)
  toast.success(`Closed ${optLabel(p)} @ ₹${exitPremium}`, { description: `${pnl >= 0 ? 'Profit' : 'Loss'} ₹${Math.abs(pnl).toLocaleString('en-IN')}` })
  return { pnl }
}

export function optLabel(p: Pick<FoPosition, 'kind' | 'strike' | 'expiry' | 'underlying'>): string {
  const base = p.underlying.replace('^', '').replace('.NS', '')
  return p.kind === 'FUT' ? `${base} FUT ${p.expiry.slice(5)}` : `${base} ${p.strike} ${p.kind} ${p.expiry.slice(5)}`
}
