'use client'

/**
 * Strategies — F&O strategy builder with live Black-Scholes premiums, an
 * interactive payoff graph, one-click templates and a genuine backtester that
 * runs SMA/RSI/momentum rules over 5 years of real daily candles.
 */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { PriceCell, SkeletonBox, PnlText, EmptyState } from '../atoms'
import { prettySymbol } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { Target, FlaskConical, Plus, Trash2, LayoutTemplate, Loader2, Activity } from 'lucide-react'

interface ChainRow { strike: number; callLtp: number; putLtp: number; callIv: number; putIv: number }
interface Leg { id: string; action: 'BUY' | 'SELL'; kind: 'CE' | 'PE'; strike: number; lots: number }

const BACKTEST_SYMBOLS = ['^NSEI', 'RELIANCE.NS', 'HDFCBANK.NS', 'TCS.NS', 'INFY.NS', 'SBIN.NS', 'TATAMOTORS.NS', 'ITC.NS']

type BacktestStrategy = 'SMA_CROSS' | 'RSI_REVERSION' | 'MOMENTUM' | 'BUY_HOLD'

export function StrategiesView() {
  const [underlying, setUnderlying] = useState('^NSEI')
  const [legs, setLegs] = useState<Leg[]>([])
  const [legKind, setLegKind] = useState<'CE' | 'PE'>('CE')
  const [legAction, setLegAction] = useState<'BUY' | 'SELL'>('BUY')
  const [legLots, setLegLots] = useState(1)

  const spotLive = useLiveStore(s => s.quotes[underlying]?.ltp)
  const { data: chain } = useQuery({
    queryKey: ['strategy-chain', underlying],
    queryFn: () => api<any>(`/api/market/options/${encodeURIComponent(underlying)}`),
    refetchInterval: 8000,
  })

  const expiry = chain?.chain?.expiries?.[0]
  const spot = spotLive ?? chain?.spot ?? 0

  const strikes = useMemo(() => {
    if (!expiry) return []
    return expiry.rows.map((r: ChainRow) => r.strike)
  }, [expiry])

  const addLeg = () => {
    if (!expiry) return
    const strike = nearest(strikes, spot)
    setLegs(l => [...l, { id: `leg-${Date.now()}-${l.length}`, action: legAction, kind: legKind, strike, lots: legLots }])
  }

  // ---------- payoff ----------
  const payoff = useMemo(() => {
    if (!expiry || legs.length === 0) return null
    const spot0 = spot
    const T = Math.max(1 / 365, expiry.daysToExpiry / 365)
    const min = spot0 * 0.85
    const max = spot0 * 1.15
    const pts: Array<{ s: number; pnl: number }> = []
    const lotSize = chain.chain.lotSize
    const premiumFor = (k: number, kind: 'CE' | 'PE') => {
      const row = (expiry.rows as ChainRow[]).find(r => r.strike === k)
      return row ? (kind === 'CE' ? row.callLtp : row.putLtp) : 0
    }
    const legPremiums = legs.map(l => ({ ...l, premium: premiumFor(l.strike, l.kind), lotSize }))
    for (let s = min; s <= max; s += (max - min) / 200) {
      let pnl = 0
      for (const l of legPremiums) {
        const intrinsic = l.kind === 'CE' ? Math.max(0, s - l.strike) : Math.max(0, l.strike - s)
        const valueAtExpiry = intrinsic // worst-case: expiry payoff
        const signed = l.action === 'BUY' ? valueAtExpiry - l.premium : l.premium - valueAtExpiry
        pnl += signed * l.lots * l.lotSize
      }
      pts.push({ s, pnl })
    }
    const breakevens: number[] = []
    for (let i = 1; i < pts.length; i++) {
      if (pts[i - 1].pnl < 0 && pts[i].pnl >= 0) breakevens.push(pts[i].s)
      if (pts[i - 1].pnl >= 0 && pts[i].pnl < 0) breakevens.push(pts[i].s)
    }
    const maxProfit = Math.max(...pts.map(p => p.pnl))
    const maxLoss = Math.min(...pts.map(p => p.pnl))
    const netPremium = legPremiums.reduce((s, l) => s + (l.action === 'BUY' ? -1 : 1) * l.premium * l.lots * l.lotSize, 0)
    return { pts, breakevens, maxProfit, maxLoss, netPremium, legs: legPremiums, spot0, min, max }
  }, [expiry, legs, spot, chain])

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
            <Target className="h-6 w-6 text-primary" /> F&O Strategies & Backtesting
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Multi-leg builder with live premiums, payoff graphs and 5-year backtests</p>
        </div>
      </div>

      <Tabs defaultValue="builder">
        <TabsList className="glass rounded-xl p-1">
          <TabsTrigger value="builder" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><Target className="h-3.5 w-3.5" /> Strategy Builder</TabsTrigger>
          <TabsTrigger value="templates" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><LayoutTemplate className="h-3.5 w-3.5" /> Templates</TabsTrigger>
          <TabsTrigger value="backtest" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><FlaskConical className="h-3.5 w-3.5" /> Backtesting</TabsTrigger>
        </TabsList>

        {/* ---------- BUILDER ---------- */}
        <TabsContent value="builder" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Select value={underlying} onValueChange={setUnderlying}>
              <SelectTrigger className="h-9 w-56 border-border bg-muted text-sm"><SelectValue /></SelectTrigger>
              <SelectContent className="border-border bg-popover">
                {BACKTEST_SYMBOLS.map(s => <SelectItem key={s} value={s}>{prettySymbol(s).replace('^', '')}</SelectItem>)}
              </SelectContent>
            </Select>
            {expiry && (
              <span className="rounded-lg bg-muted px-2.5 py-1.5 text-xs text-muted-foreground">
                Expiry <b className="text-foreground">{new Date(`${expiry.expiry}T12:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</b> · Spot <b className="num text-foreground">₹{spot.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</b>
              </span>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
            {/* legs editor */}
            <div className="glass rounded-2xl p-4">
              <h3 className="mb-3 text-sm font-bold">Legs</h3>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <div className="relative grid grid-cols-2 rounded-lg border border-border bg-black/30 p-0.5">
                  {(['BUY', 'SELL'] as const).map(a => (
                    <button key={a} onClick={() => setLegAction(a)} className={cn('relative z-10 rounded-md px-3 py-1.5 text-xs font-bold', legAction === a ? 'text-foreground' : 'text-muted-foreground')}>
                      {a}
                      {legAction === a && <span className={cn('absolute inset-0 -z-10 rounded-md', a === 'BUY' ? 'bg-up/70' : 'bg-down/70')} />}
                    </button>
                  ))}
                </div>
                <div className="relative grid grid-cols-2 rounded-lg border border-border bg-black/30 p-0.5">
                  {(['CE', 'PE'] as const).map(k => (
                    <button key={k} onClick={() => setLegKind(k)} className={cn('relative z-10 rounded-md px-3 py-1.5 text-xs font-bold', legKind === k ? 'text-foreground' : 'text-muted-foreground')}>
                      {k === 'CE' ? 'Call' : 'Put'}
                      {legKind === k && <span className="absolute inset-0 -z-10 rounded-md bg-primary/60" />}
                    </button>
                  ))}
                </div>
                <Input type="number" min={1} value={legLots} onChange={e => setLegLots(Math.max(1, Number(e.target.value) || 1))} className="num h-9 w-20 border-border bg-muted" aria-label="lots per leg" />
                <Button onClick={addLeg} disabled={!expiry} className="gradient-primary h-9 px-3 text-xs font-bold text-white"><Plus className="mr-1 h-3.5 w-3.5" /> Add leg</Button>
              </div>

              {legs.length === 0 ? (
                <EmptyState icon="box" title="No legs yet" body="Add call/put legs above, or load a ready template from the Templates tab." />
              ) : (
                <div className="space-y-2">
                  {legs.map(l => {
                    const row: ChainRow | undefined = expiry?.rows.find((r: ChainRow) => r.strike === l.strike)
                    const premium = row ? (l.kind === 'CE' ? row.callLtp : row.putLtp) : null
                    return (
                      <div key={l.id} className="flex items-center justify-between rounded-xl border border-border bg-black/20 px-3 py-2.5">
                        <div className="flex items-center gap-3">
                          <span className={cn('rounded px-2 py-0.5 text-[10px] font-extrabold', l.action === 'BUY' ? 'bg-up/15 text-up' : 'bg-down/15 text-down')}>{l.action}</span>
                          <div>
                            <p className="text-sm font-bold">{underlying.replace('^', '').replace('.NS', '')} {l.strike} {l.kind}</p>
                            <p className="num text-[11px] text-muted-foreground">Premium ₹{premium?.toFixed(2) ?? '—'} · {l.lots} lot{l.lots > 1 ? 's' : ''}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setLegs(ls => ls.map(x => (x.id === l.id ? { ...x, lots: Math.max(1, x.lots - 1) } : x)))}>−</Button>
                          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setLegs(ls => ls.map(x => (x.id === l.id ? { ...x, lots: x.lots + 1 } : x)))}>+</Button>
                          <button onClick={() => setLegs(ls => ls.filter(x => x.id !== l.id))} className="rounded-md p-1.5 text-muted-foreground hover:bg-down/10 hover:text-down" aria-label="remove leg"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {payoff && (
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl border border-border bg-black/20 p-2.5">
                    <p className="text-[10px] text-muted-foreground">Max profit</p>
                    <p className="num text-sm font-bold text-up">{payoff.maxProfit >= 9999 ? 'Unlimited' : `₹${Math.round(payoff.maxProfit).toLocaleString('en-IN')}`}</p>
                  </div>
                  <div className="rounded-xl border border-border bg-black/20 p-2.5">
                    <p className="text-[10px] text-muted-foreground">Max loss</p>
                    <p className="num text-sm font-bold text-down">{payoff.maxLoss <= -9999 ? 'Unlimited' : `₹${Math.round(payoff.maxLoss).toLocaleString('en-IN')}`}</p>
                  </div>
                  <div className="rounded-xl border border-border bg-black/20 p-2.5">
                    <p className="text-[10px] text-muted-foreground">Net premium</p>
                    <PnlText value={payoff.netPremium} format="inr" className="text-sm" />
                  </div>
                </div>
              )}
            </div>

            {/* payoff graph */}
            <div className="glass rounded-2xl p-4">
              <h3 className="mb-3 text-sm font-bold">Payoff at expiry</h3>
              {payoff ? (
                <PayoffGraph payoff={payoff} />
              ) : (
                <div className="flex h-64 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Activity className="h-8 w-8 text-primary/50" /> Add at least one leg to see the payoff
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        {/* ---------- TEMPLATES ---------- */}
        <TabsContent value="templates" className="mt-4">
          <TemplateGrid onLoad={t => setLegs(t)} spot={spot} />
        </TabsContent>

        {/* ---------- BACKTEST ---------- */}
        <TabsContent value="backtest" className="mt-4">
          <Backtester />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function nearest(strikes: number[], spot: number): number {
  if (strikes.length === 0) return spot
  return strikes.reduce((best, s) => (Math.abs(s - spot) < Math.abs(best - spot) ? s : best), strikes[0])
}

// ---------------- payoff graph ----------------

function PayoffGraph({ payoff }: { payoff: any }) {
  const w = 560
  const h = 260
  const pad = 36
  const { pts, breakevens, min, max, spot0 } = payoff
  const minY = Math.min(...pts.map(p => p.pnl), 0)
  const maxY = Math.max(...pts.map(p => p.pnl), 0)
  const x = (s: number) => pad + ((s - min) / (max - min)) * (w - 2 * pad)
  const y = (p: number) => h - pad - ((p - minY) / (maxY - minY || 1)) * (h - 2 * pad)
  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.s).toFixed(1)},${y(p.pnl).toFixed(1)}`).join(' ')
  const zeroY = y(0)
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="strategy payoff graph">
      {/* profit / loss zones */}
      <rect x={pad} y={pad} width={w - 2 * pad} height={Math.max(0, zeroY - pad)} fill="rgba(16,185,129,0.06)" />
      <rect x={pad} y={zeroY} width={w - 2 * pad} height={Math.max(0, h - pad - zeroY)} fill="rgba(239,68,68,0.06)" />
      <line x1={pad} y1={zeroY} x2={w - pad} y2={zeroY} stroke="currentColor" strokeDasharray="4 4" className="text-muted-foreground" strokeWidth="1" />
      {/* spot marker */}
      <line x1={x(spot0)} y1={pad} x2={x(spot0)} y2={h - pad} stroke="rgba(16,185,129,0.5)" strokeWidth="1.5" />
      <text x={x(spot0) + 4} y={pad + 10} fontSize="10" className="fill-up">spot ₹{Math.round(spot0).toLocaleString('en-IN')}</text>
      {/* payoff curve */}
      <motion.path d={line} fill="none" strokeWidth="2.5" className="stroke-primary" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: 'easeOut' }} strokeLinecap="round" />
      {/* breakevens */}
      {breakevens.map((b, i) => (
        <g key={i}>
          <circle cx={x(b)} cy={zeroY} r="4" className="fill-amber-400" />
          <text x={x(b)} y={zeroY - 8} fontSize="10" textAnchor="middle" className="fill-amber-400">₹{Math.round(b).toLocaleString('en-IN')}</text>
        </g>
      ))}
      <text x={pad} y={h - 8} fontSize="10" className="fill-muted-foreground">₹{Math.round(min).toLocaleString('en-IN')}</text>
      <text x={w - pad} y={h - 8} fontSize="10" textAnchor="end" className="fill-muted-foreground">₹{Math.round(max).toLocaleString('en-IN')}</text>
    </svg>
  )
}

// ---------------- templates ----------------

function TemplateGrid({ onLoad, spot }: { onLoad: (legs: Leg[]) => void; spot: number }) {
  const mk = (base: number, step: number) => (n: number) => Math.round((base + n * step) / step) * step
  const templates: Array<{ name: string; desc: string; legs: Array<[Leg['action'], Leg['kind'], number, number]> }> = [
    { name: 'Long Straddle', desc: 'Buy ATM call + put — profits from a big move either way (earnings, budget days).', legs: [['BUY', 'CE', 0, 1], ['BUY', 'PE', 0, 1]] },
    { name: 'Short Strangle', desc: 'Sell OTM call + put — theta income if the market stays inside the range.', legs: [['SELL', 'CE', 3, 1], ['SELL', 'PE', -3, 1]] },
    { name: 'Bull Call Spread', desc: 'Buy ATM call, sell higher call — defined-risk bullish debit spread.', legs: [['BUY', 'CE', 0, 1], ['SELL', 'CE', 3, 1]] },
    { name: 'Bear Put Spread', desc: 'Buy ATM put, sell lower put — defined-risk bearish debit spread.', legs: [['BUY', 'PE', 0, 1], ['SELL', 'PE', -3, 1]] },
    { name: 'Iron Condor', desc: 'Sell OTM call & put, buy further OTM wings — range-bound premium harvesting.', legs: [['SELL', 'CE', 3, 1], ['BUY', 'CE', 5, 1], ['SELL', 'PE', -3, 1], ['BUY', 'PE', -5, 1]] },
    { name: 'Butterfly', desc: 'Buy 1 ATM call, sell 2 higher calls, buy 1 far call — cheap range bet.', legs: [['BUY', 'CE', 0, 1], ['SELL', 'CE', 2, 2], ['BUY', 'CE', 4, 1]] },
  ]
  const atm = Math.round(spot / 50) * 50 || spot
  return (
    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
      {templates.map(t => (
        <div key={t.name} className="glass glass-hover rounded-2xl p-4">
          <p className="font-bold">{t.name}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t.desc}</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {t.legs.map(([a, k, off, lots], i) => (
              <span key={i} className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold', a === 'BUY' ? 'bg-up/15 text-up' : 'bg-down/15 text-down')}>
                {a} {k} {Math.round((atm + off * 50) / 50) * 50} ×{lots}
              </span>
            ))}
          </div>
          <Button
            size="sm"
            className="gradient-primary mt-3 w-full text-xs font-bold text-white"
            onClick={() => {
              const legs = t.legs.map(([a, k, off, lots], i) => ({ id: `leg-t-${Date.now()}-${i}`, action: a, kind: k, strike: Math.round((atm + off * 50) / 50) * 50, lots }))
              onLoad(legs)
              toast.success(`${t.name} loaded into the builder`, { description: 'Review legs, then check the payoff graph.' })
            }}
          >
            Load into builder
          </Button>
        </div>
      ))}
    </div>
  )
}

// ---------------- backtester ----------------

interface BtResult {
  totalReturnPct: number
  cagr: number
  winRate: number
  maxDrawdownPct: number
  trades: number
  equity: Array<{ t: number; v: number }>
  buyHold: Array<{ t: number; v: number }>
  tradeLog: Array<{ entryDate: string; exitDate: string; side: 'LONG' | 'SHORT'; entry: number; exit: number; pnlPct: number }>
}

function runBacktest(candles: Array<{ time: number; close: number }>, strategy: BacktestStrategy): BtResult {
  const closes = candles.map(c => c.close)
  const times = candles.map(c => c.time)
  const ema = (n: number) => {
    const k = 2 / (n + 1)
    let e = closes[0]
    return closes.map(c => { e = c * k + e * (1 - k); return e })
  }
  const sma = (n: number) => closes.map((_, i) => (i >= n ? closes.slice(i - n, i).reduce((s, x) => s + x, 0) / n : NaN))
  const rsiSeries = () => {
    const out: number[] = [50]
    let g = 0, l = 0
    for (let i = 1; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1]
      g = (g * 13 + Math.max(0, d)) / 14
      l = (l * 13 + Math.max(0, -d)) / 14
      out.push(l === 0 ? 100 : 100 - 100 / (1 + g / l))
    }
    return out
  }

  const sig: Array<'LONG' | 'FLAT' | 'SHORT'> = new Array(closes.length).fill('FLAT')
  if (strategy === 'SMA_CROSS') {
    const s20 = sma(20), s50 = sma(50)
    for (let i = 1; i < closes.length; i++) sig[i] = s20[i] > s50[i] ? 'LONG' : 'FLAT'
  } else if (strategy === 'RSI_REVERSION') {
    const r = rsiSeries()
    for (let i = 1; i < closes.length; i++) sig[i] = r[i] < 32 ? 'LONG' : r[i] > 68 ? 'FLAT' : sig[i - 1]
  } else if (strategy === 'MOMENTUM') {
    const e12 = ema(12), e26 = ema(26)
    for (let i = 1; i < closes.length; i++) sig[i] = e12[i] > e26[i] && closes[i] > closes[Math.max(0, i - 10)] ? 'LONG' : 'FLAT'
  } else {
    for (let i = 1; i < closes.length; i++) sig[i] = 'LONG'
  }

  const equity: Array<{ t: number; v: number }> = []
  const buyHold: Array<{ t: number; v: number }> = []
  const tradeLog: BtResult['tradeLog'] = []
  let cash = 100000, pos = 0, entry = 0, entryT = 0
  let peak = 100000, maxDd = 0, wins = 0
  for (let i = 0; i < closes.length; i++) {
    const price = closes[i]
    const want = sig[i]
    const have = pos > 0 ? 'LONG' : 'FLAT'
    if (want === 'LONG' && have === 'FLAT') { pos = cash / price; cash = 0; entry = price; entryT = i }
    if (want === 'FLAT' && have === 'LONG') {
      cash = pos * price
      const pnlPct = (price / entry - 1) * 100
      if (pnlPct >= 0) wins++
      tradeLog.push({ entryDate: new Date(times[entryT]).toISOString().slice(0, 10), exitDate: new Date(times[i]).toISOString().slice(0, 10), side: 'LONG', entry: Math.round(entry * 100) / 100, exit: Math.round(price * 100) / 100, pnlPct: Math.round(pnlPct * 100) / 100 })
      pos = 0
    }
    const total = cash + pos * price
    equity.push({ t: times[i], v: Math.round(total) })
    buyHold.push({ t: times[i], v: Math.round((100000 / closes[0]) * price) })
    peak = Math.max(peak, total)
    maxDd = Math.max(maxDd, ((peak - total) / peak) * 100)
  }
  if (pos > 0) {
    const price = closes[closes.length - 1]
    cash = pos * price
    const pnlPct = (price / entry - 1) * 100
    if (pnlPct >= 0) wins++
    tradeLog.push({ entryDate: new Date(times[entryT]).toISOString().slice(0, 10), exitDate: new Date(times[closes.length - 1]).toISOString().slice(0, 10), side: 'LONG', entry: Math.round(entry * 100) / 100, exit: Math.round(price * 100) / 100, pnlPct: Math.round(pnlPct * 100) / 100 })
    equity[equity.length - 1] = { t: times[closes.length - 1], v: Math.round(cash) }
    pos = 0
  }
  const final = cash
  const years = (closes.length / 243) || 1
  const cagr = (Math.pow(final / 100000, 1 / years) - 1) * 100
  return {
    totalReturnPct: Math.round((final / 100000 - 1) * 10000) / 100,
    cagr: Math.round(cagr * 100) / 100,
    winRate: tradeLog.length ? Math.round((wins / tradeLog.length) * 1000) / 10 : 0,
    maxDrawdownPct: Math.round(maxDd * 100) / 100,
    trades: tradeLog.length,
    equity, buyHold, tradeLog,
  }
}

function Backtester() {
  const [symbol, setSymbol] = useState('^NSEI')
  const [strategy, setStrategy] = useState<BacktestStrategy>('SMA_CROSS')
  const [period, setPeriod] = useState('1Y')
  const [result, setResult] = useState<BtResult | null>(null)
  const [running, setRunning] = useState(false)

  const days = period === '6M' ? 130 : period === '1Y' ? 250 : period === '2Y' ? 500 : 1250
  const { data: candles } = useQuery({
    queryKey: ['bt-candles', symbol],
    queryFn: () => api<{ candles: Array<{ time: number; close: number }> }>(`/api/market/candles/${encodeURIComponent(symbol)}?timeframe=1D`),
    staleTime: 60000,
  })

  const run = () => {
    if (!candles?.candles?.length) return
    setRunning(true)
    setTimeout(() => {
      const sliced = candles.candles.slice(-days)
      setResult(runBacktest(sliced, strategy))
      setRunning(false)
    }, 60)
  }

  return (
    <div className="space-y-4">
      <div className="glass flex flex-wrap items-end gap-3 rounded-2xl p-4">
        <div className="space-y-1">
          <Label className="text-xs">Instrument</Label>
          <Select value={symbol} onValueChange={setSymbol}>
            <SelectTrigger className="h-9 w-52 border-border bg-muted text-sm"><SelectValue /></SelectTrigger>
            <SelectContent className="border-border bg-popover">
              {BACKTEST_SYMBOLS.map(s => <SelectItem key={s} value={s}>{prettySymbol(s).replace('^', '')}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Strategy</Label>
          <Select value={strategy} onValueChange={v => setStrategy(v as BacktestStrategy)}>
            <SelectTrigger className="h-9 w-56 border-border bg-muted text-sm"><SelectValue /></SelectTrigger>
            <SelectContent className="border-border bg-popover">
              <SelectItem value="SMA_CROSS">SMA 20/50 Trend Cross</SelectItem>
              <SelectItem value="RSI_REVERSION">RSI Mean Reversion (14)</SelectItem>
              <SelectItem value="MOMENTUM">EMA 12/26 Momentum</SelectItem>
              <SelectItem value="BUY_HOLD">Buy &amp; Hold (benchmark)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Period</Label>
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger className="h-9 w-28 border-border bg-muted text-sm"><SelectValue /></SelectTrigger>
            <SelectContent className="border-border bg-popover">
              {['6M', '1Y', '2Y', '5Y'].map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button onClick={run} disabled={running || !candles?.candles?.length} className="gradient-primary h-9 px-5 font-bold text-white">
          {running ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FlaskConical className="mr-1.5 h-4 w-4" />} Run backtest
        </Button>
        {!candles && <SkeletonBox className="h-9 w-32" />}
      </div>

      {result && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <BtStat label="Total return" value={`${result.totalReturnPct >= 0 ? '+' : ''}${result.totalReturnPct}%`} tone={result.totalReturnPct >= 0 ? 'up' : 'down'} />
            <BtStat label="CAGR" value={`${result.cagr >= 0 ? '+' : ''}${result.cagr}%`} tone={result.cagr >= 0 ? 'up' : 'down'} />
            <BtStat label="Win rate" value={`${result.winRate}%`} />
            <BtStat label="Max drawdown" value={`-${result.maxDrawdownPct}%`} tone="down" />
            <BtStat label="Trades" value={String(result.trades)} />
            <BtStat label="Benchmark (B&H)" value={`${((result.buyHold[result.buyHold.length - 1].v / result.buyHold[0].v - 1) * 100).toFixed(1)}%`} />
          </div>

          <div className="glass rounded-2xl p-4">
            <h3 className="mb-2 text-sm font-bold">Equity curve (₹1,00,000 start) vs Buy &amp; Hold</h3>
            <EquityCurve equity={result.equity} bench={result.buyHold} />
          </div>

          <div className="glass overflow-hidden rounded-2xl">
            <div className="border-b border-border px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">Trade log — {result.tradeLog.length} trades</div>
            <div className="nice-scroll max-h-64 overflow-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead><tr className="border-b border-border/60 text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pl-4 pr-2">Entry</th><th className="px-2">Exit</th><th className="px-2 text-right">Buy ₹</th><th className="px-2 text-right">Sell ₹</th><th className="py-2 pr-4 text-right">P&L %</th>
                </tr></thead>
                <tbody>
                  {result.tradeLog.slice(0, 40).map((t, i) => (
                    <tr key={i} className="border-b border-border/40 last:border-0">
                      <td className="num py-2 pl-4 pr-2 text-xs">{t.entryDate}</td>
                      <td className="num px-2 text-xs">{t.exitDate}</td>
                      <td className="num px-2 text-right text-xs">₹{t.entry.toLocaleString('en-IN')}</td>
                      <td className="num px-2 text-right text-xs">₹{t.exit.toLocaleString('en-IN')}</td>
                      <td className="py-2 pr-4 text-right"><PnlText value={t.pnlPct} format="pct" /></td>
                    </tr>
                  ))}
                  {result.tradeLog.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-sm text-muted-foreground">No trades triggered in this period.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {!result && (
        <EmptyState icon="chart" title="Pick a strategy and run it" body="Backtests execute on real daily candles (5 years available) with the same price stream the live terminal uses." />
      )}
    </div>
  )
}

function BtStat({ label, value, tone }: { label: string; value: string; tone?: 'up' | 'down' }) {
  return (
    <div className="glass rounded-xl p-3">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn('num mt-0.5 text-lg font-bold', tone === 'up' ? 'text-up' : tone === 'down' ? 'text-down' : '')}>{value}</p>
    </div>
  )
}

function EquityCurve({ equity, bench }: { equity: Array<{ t: number; v: number }>; bench: Array<{ t: number; v: number }> }) {
  if (equity.length < 2) return null
  const w = 560, h = 240, pad = 8
  const all = [...equity.map(e => e.v), ...bench.map(e => e.v)]
  const min = Math.min(...all), max = Math.max(...all)
  const path = (rows: Array<{ t: number; v: number }>) => rows.map((e, i) => `${i === 0 ? 'M' : 'L'}${(pad + (i / (rows.length - 1)) * (w - 2 * pad)).toFixed(1)},${(h - pad - ((e.v - min) / (max - min || 1)) * (h - 2 * pad)).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="backtest equity curve">
      <path d={path(bench)} fill="none" strokeWidth="1.5" strokeDasharray="4 4" className="stroke-muted-foreground" />
      <motion.path d={path(equity)} fill="none" strokeWidth="2.5" className="stroke-primary" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: 'easeOut' }} />
    </svg>
  )
}
