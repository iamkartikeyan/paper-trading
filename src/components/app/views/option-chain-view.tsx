'use client'

/**
 * Option Chain — full NSE-style F&O terminal:
 *  · underlier picker (indices + F&O stocks) with live spot
 *  · 4 expiry tabs, OI bars, ATM highlight, ITM shading
 *  · PCR / Max-Pain / IV / total OI stats
 *  · greeks toggle (Δ Γ Θ V per row)
 *  · click any premium → BUY/SELL trade ticket in lots with real margin block
 *  · Positions tab with live MTM + square-off, Futures chain tab
 */
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { openFoPosition, closeFoPosition, listFoPositions, positionMtm, optLabel, type FoPosition } from '@/lib/fo-positions'
import { ensureOrchestrator } from '@/lib/order-orchestrator'
import { PriceCell, SkeletonBox, PnlText, EmptyState } from '../atoms'
import { prettySymbol } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { CandlestickChart, Activity, Layers, Loader2, TrendingUp, TrendingDown, Zap } from 'lucide-react'

const UNDERLIES = [
  { symbol: '^NSEI', label: 'NIFTY 50' },
  { symbol: '^NSEBANK', label: 'BANK NIFTY' },
  { symbol: '^NSMIDCP', label: 'MIDCP NIFTY' },
  { symbol: 'RELIANCE.NS', label: 'RELIANCE' },
  { symbol: 'HDFCBANK.NS', label: 'HDFCBANK' },
  { symbol: 'ICICIBANK.NS', label: 'ICICIBANK' },
  { symbol: 'SBIN.NS', label: 'SBIN' },
  { symbol: 'INFY.NS', label: 'INFY' },
  { symbol: 'TCS.NS', label: 'TCS' },
  { symbol: 'TATASTEEL.NS', label: 'TATASTEEL' },
  { symbol: 'BAJFINANCE.NS', label: 'BAJFINANCE' },
  { symbol: 'ADANIENT.NS', label: 'ADANIENT' },
  { symbol: 'LT.NS', label: 'LT' },
  { symbol: 'AXISBANK.NS', label: 'AXISBANK' },
]

interface ChainResponse {
  symbol: string
  underlyingName: string
  spot: number
  spotChangePct: number
  chain: {
    lotSize: number
    pcr: number
    maxPain: number
    ivAvg: number
    totalCallOi: number
    totalPutOi: number
    expiries: Array<{
      expiry: string
      daysToExpiry: number
      atmStrike: number
      maxPain: number
      pcr: number
      rows: Array<{
        strike: number
        callOi: number; callOiChange?: number; callVolume: number; callIv: number; callLtp: number; callChange: number
        callDelta: number; callTheta: number; callGamma: number; callVega: number
        putOi: number; putOiChange?: number; putVolume: number; putIv: number; putLtp: number; putChange: number
        putDelta: number; putTheta: number; putGamma: number; putVega: number
      }>
    }>
  }
  futures: Array<{ expiry: string; days: number; ltp: number; change: number; changePct: number; oi: number; volume: number; basis: number }>
}

export function OptionChainView() {
  const [underlying, setUnderlying] = useState('^NSEI')
  const [expiryIdx, setExpiryIdx] = useState(0)
  const [greeks, setGreeks] = useState(false)
  const [trade, setTrade] = useState<{ row: ChainResponse['chain']['expiries'][0]['rows'][0]; side: 'CE' | 'PE' } | null>(null)
  const [posRefresh, setPosRefresh] = useState(0)

  const liveSpot = useLiveStore(s => s.quotes[underlying]?.ltp)
  const { data, isLoading } = useQuery<ChainResponse>({
    queryKey: ['opt-chain', underlying],
    queryFn: () => api<ChainResponse>(`/api/market/options/${encodeURIComponent(underlying)}`),
    refetchInterval: 5000, // chain reprices live with the spot
  })

  const expiries = data?.chain.expiries ?? []
  const expiry = expiries[Math.min(expiryIdx, Math.max(0, expiries.length - 1))]

  useEffect(() => { ensureOrchestrator() }, [])

  const maxOi = useMemo(() => {
    if (!expiry) return 1
    return Math.max(...expiry.rows.map(r => Math.max(r.callOi, r.putOi)), 1)
  }, [expiry])

  const openPos = listFoPositions().filter(p => p.status === 'OPEN')
  const closedPos = listFoPositions().filter(p => p.status === 'CLOSED')
  const totalMtm = openPos.reduce((s, p) => s + (positionMtm(p) ?? 0), 0)

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
            <CandlestickChart className="h-6 w-6 text-primary" /> Option Chain
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Real-time F&O chains with greeks, OI build-up and one-click trade tickets</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-up/30 bg-up/10 px-2.5 py-1 text-[11px] font-semibold text-up">
            <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-up live-dot" /> Real-time · repriced every 5s
          </span>
        </div>
      </div>

      {/* underlier strip */}
      <div className="nice-scroll flex gap-2 overflow-x-auto pb-1">
        {UNDERLIES.map(u => (
          <button
            key={u.symbol}
            onClick={() => { setUnderlying(u.symbol); setExpiryIdx(0) }}
            className={cn(
              'shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition-all',
              underlying === u.symbol ? 'gradient-primary text-foreground shadow-lg' : 'glass glass-hover text-muted-foreground'
            )}
          >
            {u.label}
          </button>
        ))}
      </div>

      {/* stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatTile label="Spot" value={liveSpot ? `₹${(liveSpot || data?.spot || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : data?.spot?.toLocaleString('en-IN')} sub={`${data?.spotChangePct != null ? (data.spotChangePct >= 0 ? '+' : '') + data.spotChangePct + '%' : ''} today`} tone={(data?.spotChangePct ?? 0) >= 0 ? 'up' : 'down'} />
        <StatTile label="PCR" value={data?.chain.pcr?.toFixed(2)} sub={data && data.chain.pcr > 1 ? 'Bullish bias' : 'Bearish bias'} />
        <StatTile label="Max Pain" value={data?.chain.maxPain?.toLocaleString('en-IN')} sub="Highest writer payout zone" />
        <StatTile label="India VIX / IV" value={`${data?.chain.ivAvg?.toFixed(1) ?? '—'}%`} sub="Avg implied volatility" />
        <StatTile label="Total CE OI" value={compactOi(data?.chain.totalCallOi ?? 0)} sub="Contracts" />
        <StatTile label="Total PE OI" value={compactOi(data?.chain.totalPutOi ?? 0)} sub="Contracts" />
      </div>

      <Tabs defaultValue="chain" onValueChange={() => setPosRefresh(x => x + 1)}>
        <TabsList className="glass rounded-xl p-1">
          <TabsTrigger value="chain" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><CandlestickChart className="h-3.5 w-3.5" /> Chain</TabsTrigger>
          <TabsTrigger value="futures" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><Zap className="h-3.5 w-3.5" /> Futures</TabsTrigger>
          <TabsTrigger value="positions" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs">
            <Layers className="h-3.5 w-3.5" /> F&O Positions
            {openPos.length > 0 && <span className="ml-1 rounded-full bg-primary/15 px-1.5 text-[10px] font-bold text-primary">{openPos.length}</span>}
          </TabsTrigger>
        </TabsList>

        {/* ============== CHAIN ============== */}
        <TabsContent value="chain" className="mt-3">
          {/* expiry tabs + greeks toggle */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {expiries.map((e, i) => (
                <button
                  key={e.expiry}
                  onClick={() => setExpiryIdx(i)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                    expiryIdx === i ? 'bg-primary/15 text-primary ring-1 ring-primary/30' : 'text-muted-foreground hover:bg-muted'
                  )}
                >
                  {formatExpiry(e.expiry)}
                  <span className="ml-1.5 text-[10px] opacity-70">{e.daysToExpiry === 0 ? 'today' : `${e.daysToExpiry}d`}</span>
                </button>
              ))}
            </div>
            <button
              onClick={() => setGreeks(g => !g)}
              className={cn('rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors', greeks ? 'bg-primary/15 text-primary ring-1 ring-primary/30' : 'glass text-muted-foreground hover:text-foreground')}
            >
              {greeks ? 'Greeks: ON' : 'Show Greeks'}
            </button>
          </div>

          {isLoading || !expiry ? (
            <SkeletonBox className="h-[480px] rounded-2xl" />
          ) : (
            <div className="glass overflow-hidden rounded-2xl">
              <div className="nice-scroll max-h-[68vh] overflow-auto">
                <table className="w-full min-w-[900px] text-[11px]">
                  <thead className="sticky top-0 z-10 bg-card/97 backdrop-blur">
                    <tr className="border-b border-border text-[10px] uppercase tracking-wide text-muted-foreground">
                      <th colSpan={greeks ? 7 : 5} className="bg-up/5 px-2 py-2 text-center font-bold text-up">CALLS</th>
                      <th className="bg-muted/80 px-2 py-2 text-center font-bold">Strike</th>
                      <th colSpan={greeks ? 7 : 5} className="bg-down/5 px-2 py-2 text-center font-bold text-down">PUTS</th>
                    </tr>
                    <tr className="border-b border-border text-[10px] uppercase tracking-wide text-muted-foreground">
                      <th className="px-2 py-1.5 text-right">OI</th>
                      <th className="px-2 py-1.5 text-right">OI Chg</th>
                      <th className="px-2 py-1.5 text-right">Volume</th>
                      <th className="px-2 py-1.5 text-right">IV</th>
                      {greeks && <><th className="px-1.5 py-1.5 text-right">Δ</th><th className="px-1.5 py-1.5 text-right">Θ</th><th className="px-1.5 py-1.5 text-right">Γ</th></>}
                      <th className="px-2 py-1.5 text-right font-bold">LTP</th>
                      <th className="bg-muted/90 px-2 py-1.5 text-center font-bold">—</th>
                      <th className="px-2 py-1.5 text-right font-bold">LTP</th>
                      {greeks && <><th className="px-1.5 py-1.5 text-right">Δ</th><th className="px-1.5 py-1.5 text-right">Θ</th><th className="px-1.5 py-1.5 text-right">Γ</th></>}
                      <th className="px-2 py-1.5 text-right">IV</th>
                      <th className="px-2 py-1.5 text-right">Volume</th>
                      <th className="px-2 py-1.5 text-right">OI Chg</th>
                      <th className="px-2 py-1.5 pr-3 text-right">OI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expiry.rows.map(r => {
                      const atm = Math.abs(r.strike - expiry.atmStrike) < (data!.chain.lotSize ? 0.01 : 0.01) || r.strike === expiry.atmStrike
                      return (
                        <tr key={r.strike} className={cn('border-b border-border/40', atm ? 'bg-primary/10' : 'hover:bg-muted/40')}>
                          {/* CALL side */}
                          <OiCell oi={r.callOi} max={maxOi} dir="call" />
                          <td className={cn('num px-2 py-1.5 text-right', (r.callOiChange ?? 0) >= 0 ? 'text-up' : 'text-down')}>{(r.callOiChange ?? 0) >= 0 ? '+' : ''}{compactOi(r.callOiChange ?? 0)}</td>
                          <td className="num px-2 py-1.5 text-right text-muted-foreground">{compactOi(r.callVolume)}</td>
                          <td className="num px-2 py-1.5 text-right text-muted-foreground">{r.callIv.toFixed(1)}</td>
                          {greeks && <><td className="num px-1.5 py-1.5 text-right text-muted-foreground">{r.callDelta.toFixed(2)}</td><td className="num px-1.5 py-1.5 text-right text-muted-foreground">{r.callTheta.toFixed(1)}</td><td className="num px-1.5 py-1.5 text-right text-muted-foreground">{r.callGamma.toExponential(1)}</td></>}
                          <td className="px-2 py-1.5 text-right">
                            <button onClick={() => setTrade({ row: r, side: 'CE' })} className="num rounded px-1.5 py-0.5 font-bold text-up hover:bg-up/10" title="Buy/Sell this CALL">
                              {r.callLtp.toFixed(2)}
                              <span className={cn('ml-1 text-[9px]', r.callChange >= 0 ? 'text-up' : 'text-down')}>{r.callChange >= 0 ? '▲' : '▼'}{Math.abs(r.callChange).toFixed(1)}</span>
                            </button>
                          </td>
                          {/* strike */}
                          <td className={cn('px-2 py-1.5 text-center font-extrabold', atm ? 'text-primary' : '')}>{r.strike.toLocaleString('en-IN')}</td>
                          {/* PUT side */}
                          <td className="px-2 py-1.5 text-right">
                            <button onClick={() => setTrade({ row: r, side: 'PE' })} className="num rounded px-1.5 py-0.5 font-bold text-down hover:bg-down/10" title="Buy/Sell this PUT">
                              <span className={cn('mr-1 text-[9px]', r.putChange >= 0 ? 'text-up' : 'text-down')}>{r.putChange >= 0 ? '▲' : '▼'}{Math.abs(r.putChange).toFixed(1)}</span>
                              {r.putLtp.toFixed(2)}
                            </button>
                          </td>
                          {greeks && <><td className="num px-1.5 py-1.5 text-right text-muted-foreground">{r.putDelta.toFixed(2)}</td><td className="num px-1.5 py-1.5 text-right text-muted-foreground">{r.putTheta.toFixed(1)}</td><td className="num px-1.5 py-1.5 text-right text-muted-foreground">{r.putGamma.toExponential(1)}</td></>}
                          <td className="num px-2 py-1.5 text-right text-muted-foreground">{r.putIv.toFixed(1)}</td>
                          <td className="num px-2 py-1.5 text-right text-muted-foreground">{compactOi(r.putVolume)}</td>
                          <td className={cn('num px-2 py-1.5 text-right', (r.putOiChange ?? 0) >= 0 ? 'text-up' : 'text-down')}>{(r.putOiChange ?? 0) >= 0 ? '+' : ''}{compactOi(r.putOiChange ?? 0)}</td>
                          <OiCell oi={r.putOi} max={maxOi} dir="put" />
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-[10px] text-muted-foreground">
                <span>Lot size <b className="num text-foreground">{data.chain.lotSize}</b> · highlighted row = ATM (₹{expiry.atmStrike.toLocaleString('en-IN')})</span>
                <span>Expiry max pain <b className="num text-foreground">₹{expiry.maxPain.toLocaleString('en-IN')}</b> · expiry PCR <b className="num text-foreground">{expiry.pcr.toFixed(2)}</b></span>
              </div>
            </div>
          )}
        </TabsContent>

        {/* ============== FUTURES ============== */}
        <TabsContent value="futures" className="mt-3">
          <div className="glass overflow-hidden rounded-2xl">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="py-2.5 pl-4 pr-2 font-semibold">Contract</th>
                  <th className="px-2 py-2.5 text-right font-semibold">LTP</th>
                  <th className="px-2 py-2.5 text-right font-semibold">Change</th>
                  <th className="px-2 py-2.5 text-right font-semibold">Basis</th>
                  <th className="hidden px-2 py-2.5 text-right font-semibold sm:table-cell">Open Interest</th>
                  <th className="hidden px-2 py-2.5 text-right font-semibold sm:table-cell">Volume</th>
                  <th className="px-2 py-2.5 pr-4 text-right font-semibold">Trade</th>
                </tr>
              </thead>
              <tbody>
                {(data?.futures ?? []).map(f => (
                  <tr key={f.expiry} className="border-b border-border/60 last:border-0">
                    <td className="py-2.5 pl-4 pr-2">
                      <p className="font-bold">{prettySymbol(data!.symbol).replace('^', '')} FUT</p>
                      <p className="text-[11px] text-muted-foreground">{formatExpiry(f.expiry)} · {f.days}d</p>
                    </td>
                    <td className="px-2 py-2.5 text-right"><PriceCell value={f.ltp} className="font-bold" /></td>
                    <td className={cn('num px-2 py-2.5 text-right text-xs font-semibold', f.changePct >= 0 ? 'text-up' : 'text-down')}>{f.changePct >= 0 ? '+' : ''}{f.changePct}%</td>
                    <td className="num px-2 py-2.5 text-right text-xs text-muted-foreground">+₹{f.basis.toFixed(2)}</td>
                    <td className="num hidden px-2 py-2.5 text-right text-xs sm:table-cell">{f.oi.toLocaleString('en-IN')}</td>
                    <td className="num hidden px-2 py-2.5 text-right text-xs sm:table-cell">{f.volume.toLocaleString('en-IN')}</td>
                    <td className="px-2 py-2.5 pr-4 text-right">
                      <button onClick={() => openFuture(data!.symbol, data!.underlyingName, f.expiry, f.ltp, data!.chain.lotSize)} className="rounded-lg bg-up/15 px-2.5 py-1 text-[11px] font-bold text-up hover:bg-up/25">Buy</button>
                    </td>
                  </tr>
                ))}
                {isLoading && Array.from({ length: 3 }).map((_, i) => <tr key={i}><td colSpan={7} className="p-3"><SkeletonBox className="h-9" /></td></tr>)}
              </tbody>
            </table>
          </div>
        </TabsContent>

        {/* ============== POSITIONS ============== */}
        <TabsContent value="positions" className="mt-3" key={posRefresh}>
          <FoPositionsTable />
        </TabsContent>
      </Tabs>

      {/* trade ticket */}
      <TradeTicket
        trade={trade}
        onClose={() => setTrade(null)}
        lotSize={data?.chain.lotSize ?? 1}
        underlying={underlying}
        underlyingName={data?.underlyingName ?? underlying}
        expiry={expiry?.expiry ?? ''}
        onDone={() => setPosRefresh(x => x + 1)}
      />
    </div>
  )
}

async function openFuture(underlying: string, name: string, expiry: string, price: number, lotSize: number) {
  try {
    await openFoPosition({ underlying, underlyingName: name, kind: 'FUT', expiry, side: 'LONG', lots: 1, lotSize, premium: price })
  } catch (e) {
    // toast already shown by store on success; error surfaces margin issues
  }
}

function FoPositionsTable() {
  const [, force] = useState(0)
  useEffect(() => {
    const h = () => force(x => x + 1)
    window.addEventListener('fo-positions-update', h)
    return () => window.removeEventListener('fo-positions-update', h)
  }, [])
  const open = listFoPositions().filter(p => p.status === 'OPEN')
  const closed = listFoPositions().filter(p => p.status === 'CLOSED')
  const mtm = open.reduce((s, p) => s + (positionMtm(p) ?? 0), 0)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <StatTile label="Open positions" value={String(open.length)} sub="Live MTM tracked" />
        <StatTile label="Unrealised MTM" value={mtm === 0 ? '₹0' : `${mtm > 0 ? '+' : '-'}₹${Math.abs(mtm).toLocaleString('en-IN')}`} tone={mtm >= 0 ? 'up' : 'down'} sub="Marks every 5s" />
        <StatTile label="Margin in use" value={`₹${open.reduce((s, p) => s + p.marginBlocked, 0).toLocaleString('en-IN')}`} sub="Blocked from wallet" />
      </div>

      <div className="glass overflow-hidden rounded-2xl">
        <div className="border-b border-border px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">Open positions</div>
        {open.length === 0 ? (
          <div className="p-4"><EmptyState icon="box" title="No open F&O positions" body="Pick any strike in the Chain tab and click a premium to place your first option trade." /></div>
        ) : (
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border/60 text-left text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="py-2 pl-4 pr-2">Position</th><th className="px-2 text-right">Side</th><th className="px-2 text-right">Entry</th>
              <th className="px-2 text-right">LTP</th><th className="hidden px-2 text-right sm:table-cell">Margin</th>
              <th className="px-2 text-right">MTM</th><th className="py-2 pr-4 text-right"></th>
            </tr></thead>
            <tbody>
              {open.map(p => {
                const ltp = positionMtm(p) !== null ? (p.side === 'LONG' ? (p.entryPremium + (positionMtm(p)! / (p.lots * p.lotSize))) : (p.entryPremium - (positionMtm(p)! / (p.lots * p.lotSize)))) : null
                return (
                  <tr key={p.id} className="border-b border-border/40 last:border-0">
                    <td className="py-2.5 pl-4 pr-2">
                      <p className="font-bold">{optLabel(p)}</p>
                      <p className="text-[11px] text-muted-foreground">{p.lots} lot × {p.lotSize} · opened {new Date(p.openedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</p>
                    </td>
                    <td className="px-2 text-right"><span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold', p.side === 'LONG' ? 'bg-up/15 text-up' : 'bg-down/15 text-down')}>{p.side}</span></td>
                    <td className="num px-2 text-right">₹{p.entryPremium.toFixed(2)}</td>
                    <td className="num px-2 text-right">{ltp != null ? `₹${ltp.toFixed(2)}` : '—'}</td>
                    <td className="num hidden px-2 text-right text-xs text-muted-foreground sm:table-cell">₹{p.marginBlocked.toLocaleString('en-IN')}</td>
                    <td className="px-2 text-right"><PnlText value={positionMtm(p)} /></td>
                    <td className="py-2 pr-4 text-right">
                      <Button size="sm" variant="outline" className="h-7 border-border px-2 text-[11px]" onClick={async () => {
                        const now = positionMtm(p)
                        const l = ltp ?? p.entryPremium
                        try { await closeFoPosition(p.id, Math.round(l * 100) / 100) } catch (e) { /* toast shown */ }
                      }}>Square off</Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {closed.length > 0 && (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="border-b border-border px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">Closed positions</div>
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border/60 text-left text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="py-2 pl-4 pr-2">Position</th><th className="px-2 text-right">Entry</th><th className="px-2 text-right">Exit</th>
              <th className="px-2 text-right">Realised P&L</th><th className="py-2 pr-4 text-right">Closed</th>
            </tr></thead>
            <tbody>
              {closed.slice(0, 20).map(p => (
                <tr key={p.id} className="border-b border-border/40 last:border-0">
                  <td className="py-2.5 pl-4 pr-2 font-semibold">{optLabel(p)} <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{p.side}</span></td>
                  <td className="num px-2 text-right">₹{p.entryPremium.toFixed(2)}</td>
                  <td className="num px-2 text-right">₹{p.exitPremium?.toFixed(2)}</td>
                  <td className="px-2 text-right"><PnlText value={p.realizedPnl} /></td>
                  <td className="py-2 pr-4 text-right text-[11px] text-muted-foreground">{p.closedAt ? new Date(p.closedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function TradeTicket({ trade, onClose, lotSize, underlying, underlyingName, expiry, onDone }: {
  trade: { row: any; side: 'CE' | 'PE' } | null
  onClose: () => void
  lotSize: number
  underlying: string
  underlyingName: string
  expiry: string
  onDone: () => void
}) {
  const [mode, setMode] = useState<'BUY' | 'SELL'>('BUY')
  const [lots, setLots] = useState(1)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (trade) { setMode('BUY'); setLots(1) } }, [trade?.row?.strike, trade?.side])

  const premium = trade ? (trade.side === 'CE' ? trade.row.callLtp : trade.row.putLtp) : 0
  const marginEst = mode === 'BUY' ? premium * lots * lotSize : Math.round(Math.max(premium * lots * lotSize * 0.35, premium * lots * lotSize * 1.6))

  return (
    <Dialog open={!!trade} onOpenChange={o => !o && onClose()}>
      <DialogContent className="border-border bg-popover/97 backdrop-blur-xl sm:max-w-sm">
        {trade && (
          <>
            <DialogHeader>
              <DialogTitle className="font-[family-name:var(--font-display)]">
                {underlying.replace('^', '').replace('.NS', '')} {trade.row.strike} {trade.side}
              </DialogTitle>
              <DialogDescription className="text-xs">{formatExpiry(expiry)} expiry · lot size {lotSize} · real-time premium</DialogDescription>
            </DialogHeader>
            <div className="relative grid grid-cols-2 rounded-xl border border-border bg-black/30 p-1">
              {(['BUY', 'SELL'] as const).map(s => (
                <button key={s} onClick={() => setMode(s)} className={cn('relative z-10 rounded-lg py-2 text-sm font-bold transition-colors', mode === s ? 'text-foreground' : 'text-muted-foreground')}>
                  {s === 'BUY' ? 'BUY (Long)' : 'SELL (Short)'}
                  {mode === s && <motion.span layoutId="fo-pill" className={cn('absolute inset-0 -z-10 rounded-lg', s === 'BUY' ? 'bg-up/80' : 'bg-down/80')} />}
                </button>
              ))}
            </div>
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Lots</Label>
                  <Input type="number" min={1} value={lots} onChange={e => setLots(Math.max(1, Math.floor(Number(e.target.value) || 1)))} className="num h-9 border-border bg-muted" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Premium (LTP)</Label>
                  <div className="num flex h-9 items-center rounded-lg border border-border bg-muted px-3 text-sm font-bold">₹{premium.toFixed(2)}</div>
                </div>
              </div>
              <div className="space-y-1 rounded-xl border border-border bg-black/25 p-3 text-xs">
                <div className="flex justify-between"><span className="text-muted-foreground">Units</span><span className="num font-semibold">{lots * lotSize}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Premium value</span><span className="num font-semibold">₹{(premium * lots * lotSize).toLocaleString('en-IN')}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">{mode === 'BUY' ? 'Premium payable' : 'Margin estimate (SPAN+exposure)'}</span><span className="num font-bold">₹{marginEst.toLocaleString('en-IN')}</span></div>
              </div>
              <p className="text-[10px] leading-relaxed text-muted-foreground">
                {mode === 'BUY' ? 'Premium is debited from your virtual wallet; profit = premium movement × units.' : 'Margin is blocked from your virtual wallet; unlimited-risk short position with real-time MTM.'}
              </p>
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={onClose} className="border-white/12 bg-transparent">Cancel</Button>
              <Button
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await openFoPosition({ underlying, underlyingName, kind: trade.side, strike: trade.row.strike, expiry, side: mode === 'BUY' ? 'LONG' : 'SHORT', lots, lotSize, premium })
                    onDone()
                    onClose()
                  } catch (e) {
                    /* error toast handled */
                  } finally { setBusy(false) }
                }}
                className={cn('text-foreground', mode === 'BUY' ? 'bg-up hover:bg-up/90' : 'bg-down hover:bg-down/90')}
              >
                {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Confirm {mode}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function StatTile({ label, value, sub, tone }: { label: string; value?: string; sub?: string; tone?: 'up' | 'down' }) {
  return (
    <div className="glass rounded-xl p-3">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn('num mt-0.5 text-base font-bold', tone === 'up' ? 'text-up' : tone === 'down' ? 'text-down' : '')}>{value ?? '—'}</p>
      {sub && <p className="text-[10px] text-muted-foreground">{sub}</p>}
    </div>
  )
}

function OiCell({ oi, max, dir }: { oi: number; max: number; dir: 'call' | 'put' }) {
  const pct = Math.max(3, Math.round((oi / max) * 100))
  return (
    <td className="relative px-2 py-1.5">
      <div className="absolute inset-y-1 right-0.5 rounded-sm" style={{ width: `${pct * 0.5}%`, background: dir === 'call' ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)' }} />
      <span className="num relative text-right font-medium">{compactOi(oi)}</span>
    </td>
  )
}

function compactOi(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—'
  if (Math.abs(n) >= 1e7) return `${(n / 1e7).toFixed(2)}Cr`
  if (Math.abs(n) >= 1e5) return `${(n / 1e5).toFixed(2)}L`
  if (Math.abs(n) >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return String(Math.round(n))
}

function formatExpiry(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`)
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }).toUpperCase()
}
