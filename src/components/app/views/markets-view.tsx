'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { navigate } from '@/lib/hash-router'
import { subscribeSymbols, unsubscribeSymbols } from '@/lib/socket'
import { useLiveStore } from '@/stores/live-store'
import { PriceCell, ChangePill, EmptyState, SkeletonBox } from '../atoms'
import { formatCompactINR, prettySymbol } from '@/lib/format'
import { NSE_COMPANIES, SECTORS, ETF_LIST } from '@shared/instruments-data'
import { CompanyLogo } from '../company-logo'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import {
  TrendingUp, TrendingDown, Flame, ArrowUpDown, BarChart3, Globe2, PieChart,
  Search, ChevronRight, Activity, Landmark, CircleDollarSign,
} from 'lucide-react'

interface ExploreData {
  gainers: Mover[]
  losers: Mover[]
  active: Mover[]
  byValue: Mover[]
  sectors: Array<{ sector: string; changePct: number; advancing: number; declining: number; stocks: number; mcapCr: number }>
  breadth: { advances: number; declines: number; unchanged: number; total: number }
  indices: IndexRow[]
  nearHigh: Array<{ symbol: string; name: string; ltp: number; changePct: number; high52: number; pctFromHigh: number }>
  nearLow: Array<{ symbol: string; name: string; ltp: number; changePct: number; low52: number; pctFromHigh: number }>
  heatmap: Array<{ symbol: string; name: string; sector: string; changePct: number; ltp: number; mcapCr: number }>
  etfs: Array<{ symbol: string; name: string; category: string; tracks: string; aumCr: number; ltp: number; changePct: number; expenseRatio: number }>
  usStocks: Array<{ symbol: string; name: string; ltp: number; changePct: number }>
  buckets: Array<{ class: string; stocks: Array<{ symbol: string; name: string; ltp: number; changePct: number }> }>
}
interface Mover { symbol: string; name: string; ltp: number; changePct: number; volume: number; valueCr: number; sector: string; mcapCr: number }
interface IndexRow { symbol: string; name: string; shortName: string; kind: string; ltp: number; change: number; changePct: number; dayHigh: number; dayLow: number }

const TABS = [
  { value: 'overview', label: 'Overview', icon: PieChart },
  { value: 'all', label: 'All Stocks', icon: BarChart3 },
  { value: 'gainers', label: 'Gainers', icon: TrendingUp },
  { value: 'losers', label: 'Losers', icon: TrendingDown },
  { value: 'active', label: 'Most Active', icon: Flame },
  { value: '52w', label: '52-Week', icon: ArrowUpDown },
  { value: 'sectors', label: 'Sectors', icon: Landmark },
  { value: 'etf', label: 'ETFs', icon: CircleDollarSign },
  { value: 'global', label: 'Global', icon: Globe2 },
]

function heatColor(pct: number): string {
  if (pct >= 3) return 'bg-up text-white'
  if (pct >= 1.5) return 'bg-up/75 text-white'
  if (pct >= 0.4) return 'bg-up/45'
  if (pct > -0.4) return 'bg-muted'
  if (pct > -1.5) return 'bg-down/40'
  if (pct > -3) return 'bg-down/65 text-white'
  return 'bg-down/85 text-white'
}

export function MarketsView() {
  const [tab, setTab] = useState('overview')
  const [q, setQ] = useState('')
  const [sectorFilter, setSectorFilter] = useState('All')
  const quotes = useLiveStore(s => s.quotes)

  const { data: ex, isLoading } = useQuery<ExploreData>({
    queryKey: ['explore'],
    queryFn: async () => {
      const res = await fetch('/api/market/explore')
      if (!res.ok) throw new Error('explore failed')
      return res.json()
    },
    staleTime: 15000,
    refetchInterval: 30000,
  })

  // subscribe to live ticks for the visible universe
  useEffect(() => {
    const symbols = NSE_COMPANIES.map(c => c.symbol)
    subscribeSymbols(symbols)
    return () => unsubscribeSymbols(symbols)
  }, [])

  const liveOf = (symbol: string) => quotes[symbol]

  const allStocks = useMemo(() => {
    let list = NSE_COMPANIES.map(c => {
      const live = quotes[c.symbol]
      const base = ex?.heatmap.find(h => h.symbol === c.symbol)
      return {
        symbol: c.symbol,
        name: c.name,
        sector: c.sector,
        industry: c.industry,
        mcapCr: c.mcapCr,
        mcapClass: c.mcapClass,
        isNifty50: c.isNifty50,
        ltp: live?.ltp ?? base?.ltp ?? c.basePrice,
        changePct: live?.changePct ?? base?.changePct ?? 0,
        volume: live?.volume ?? 0,
      }
    })
    if (sectorFilter !== 'All') list = list.filter(s => s.sector === sectorFilter)
    if (q.trim()) {
      const needle = q.trim().toLowerCase()
      list = list.filter(s => s.symbol.toLowerCase().includes(needle) || s.name.toLowerCase().includes(needle))
    }
    return list
  }, [q, sectorFilter, quotes, ex])

  const sorted = useMemo(() => {
    const arr = [...allStocks]
    if (tab === 'gainers') arr.sort((a, b) => b.changePct - a.changePct)
    else if (tab === 'losers') arr.sort((a, b) => a.changePct - b.changePct)
    else arr.sort((a, b) => b.mcapCr - a.mcapCr)
    return arr
  }, [allStocks, tab])

  return (
    <div className="space-y-5">
      {/* header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">Markets</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Live NSE & BSE coverage · {ex?.breadth.advances ?? '—'} advancing / {ex?.breadth.declines ?? '—'} declining
          </p>
        </div>
        {ex && (
          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-lg bg-up/10 px-2.5 py-1.5 font-bold text-up">▲ {ex.breadth.advances}</span>
            <span className="rounded-lg bg-down/10 px-2.5 py-1.5 font-bold text-down">▼ {ex.breadth.declines}</span>
            <span className="rounded-lg bg-muted px-2.5 py-1.5 font-medium text-muted-foreground">— {ex.breadth.unchanged}</span>
          </div>
        )}
      </div>

      {/* tabs */}
      <div className="nice-scroll -mx-1 overflow-x-auto pb-1">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="h-auto w-max gap-1 bg-muted/60 p-1">
            {TABS.map(t => (
              <TabsTrigger key={t.value} value={t.value} className="gap-1.5 rounded-lg px-3 py-1.5 text-[13px] data-[state=active]:bg-card">
                <t.icon className="h-3.5 w-3.5" />
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {/* ================= OVERVIEW ================= */}
      {tab === 'overview' && (
        <div className="space-y-5">
          {/* indices */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {(ex?.indices ?? []).filter(i => i.kind !== 'GLOBAL').slice(0, 6).map(idx => {
              const live = liveOf(idx.symbol)
              const ltp = live?.ltp ?? idx.ltp
              const chg = live?.changePct ?? idx.changePct
              return (
                <button key={idx.symbol} onClick={() => navigate(`/stock/${encodeURIComponent(idx.symbol)}`)} className="glass glass-hover rounded-xl p-3.5 text-left">
                  <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{idx.shortName}</p>
                  <PriceCell value={ltp} className="mt-1 text-lg font-bold" />
                  <ChangePill change={live?.change ?? idx.change} changePct={chg} className="mt-0.5 block" />
                </button>
              )
            })}
            {isLoading && Array.from({ length: 6 }).map((_, i) => <SkeletonBox key={i} className="h-24 rounded-xl" />)}
          </div>

          {/* movers + heatmap */}
          <div className="grid gap-4 lg:grid-cols-2">
            <MoverList title="Top Gainers" icon={<TrendingUp className="h-4 w-4 text-up" />} rows={(ex?.gainers ?? []).slice(0, 8)} liveOf={liveOf} />
            <MoverList title="Top Losers" icon={<TrendingDown className="h-4 w-4 text-down" />} rows={(ex?.losers ?? []).slice(0, 8)} liveOf={liveOf} />
          </div>

          {/* market heatmap */}
          <Card>
            <CardContent className="p-5">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="flex items-center gap-2 font-bold"><Activity className="h-4 w-4 text-primary" /> Market Heatmap</h3>
                <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <span className="h-3 w-5 rounded bg-down/70" /> loss <span className="h-3 w-5 rounded bg-muted" /> flat <span className="h-3 w-5 rounded bg-up/70" /> gain
                </div>
              </div>
              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10">
                {(ex?.heatmap ?? []).slice(0, 80).map(h => {
                  const live = liveOf(h.symbol)
                  const pct = live?.changePct ?? h.changePct
                  return (
                    <button
                      key={h.symbol}
                      onClick={() => navigate(`/stock/${encodeURIComponent(h.symbol)}`)}
                      className={cn('rounded-lg p-2 text-left transition-transform hover:scale-105', heatColor(pct))}
                      title={`${h.name} · ${pct >= 0 ? '+' : ''}${Number(pct ?? 0).toFixed(2)}%`}
                    >
                      <p className="truncate text-[10px] font-extrabold">{h.symbol.replace('.NS', '')}</p>
                      <p className="num text-[10px] font-semibold opacity-90">{pct >= 0 ? '+' : ''}{Number(pct ?? 0).toFixed(2)}%</p>
                    </button>
                  )
                })}
                {isLoading && Array.from({ length: 40 }).map((_, i) => <SkeletonBox key={i} className="h-12 rounded-lg" />)}
              </div>
            </CardContent>
          </Card>

          {/* sectors summary */}
          <Card>
            <CardContent className="p-5">
              <h3 className="mb-4 font-bold">Sector Performance</h3>
              <div className="space-y-2.5">
                {(ex?.sectors ?? []).map(s => (
                  <div key={s.sector} className="flex items-center gap-3">
                    <button onClick={() => { setSectorFilter(s.sector); setTab('all') }} className="w-36 shrink-0 text-left text-sm font-medium hover:text-primary sm:w-44">
                      {s.sector}
                    </button>
                    <div className="relative h-5 flex-1 overflow-hidden rounded-md bg-muted">
                      <div
                        className={cn('absolute top-0 h-full', s.changePct >= 0 ? 'bg-up/70' : 'bg-down/70')}
                        style={{ left: s.changePct >= 0 ? '50%' : `${50 - Math.min(Math.abs(s.changePct) * 9, 50)}%`, width: `${Math.min(Math.abs(s.changePct) * 9, 50)}%` }}
                      />
                      <div className="absolute left-1/2 top-0 h-full w-px bg-border" />
                    </div>
                    <span className={cn('num w-14 text-right text-xs font-bold', s.changePct >= 0 ? 'text-up' : 'text-down')}>
                      {s.changePct >= 0 ? '+' : ''}{Number(s.changePct ?? 0).toFixed(2)}%
                    </span>
                    <span className="hidden w-24 text-right text-[11px] text-muted-foreground sm:block">{s.advancing}▲ {s.declining}▼</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ================= TABLE TABS ================= */}
      {(tab === 'all' || tab === 'gainers' || tab === 'losers' || tab === 'active') && (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search 150+ stocks…" className="pl-9" />
            </div>
            <div className="nice-scroll flex gap-1 overflow-x-auto">
              <button onClick={() => setSectorFilter('All')} className={cn('shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors', sectorFilter === 'All' ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted')}>
                All sectors
              </button>
              {SECTORS.map(s => (
                <button key={s.name} onClick={() => setSectorFilter(s.name)} className={cn('shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors', sectorFilter === s.name ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted')}>
                  {s.name.split(' ')[0]}
                </button>
              ))}
            </div>
          </div>
          <div className="nice-scroll max-h-[70vh] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="py-2.5 pl-4 pr-2 font-semibold">Stock</th>
                  <th className="px-2 py-2.5 text-right font-semibold">LTP</th>
                  <th className="px-2 py-2.5 text-right font-semibold">Change</th>
                  <th className="hidden px-2 py-2.5 text-right font-semibold sm:table-cell">Volume</th>
                  <th className="hidden px-2 py-2.5 text-right font-semibold md:table-cell">Mkt Cap</th>
                  <th className="hidden px-2 py-2.5 pr-4 text-right font-semibold lg:table-cell">Sector</th>
                </tr>
              </thead>
              <tbody>
                {sorted.slice(0, 160).map(s => {
                  const live = quotes[s.symbol]
                  return (
                    <tr key={s.symbol} className="row-hover cursor-pointer border-b border-border/60 last:border-0" onClick={() => navigate(`/stock/${encodeURIComponent(s.symbol)}`)}>
                      <td className="py-2.5 pl-4 pr-2">
                        <div className="flex items-center gap-2.5">
                          <CompanyLogo symbol={s.symbol} name={s.name} size={28} />
                          <div className="min-w-0">
                            <p className="truncate font-semibold">{prettySymbol(s.symbol)}</p>
                            <p className="truncate text-[11px] text-muted-foreground">{s.name}</p>
                          </div>
                          {s.isNifty50 && <span className="hidden rounded bg-amber-400/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-accent xl:inline">N50</span>}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right"><PriceCell value={live?.ltp ?? s.ltp} className="font-semibold" /></td>
                      <td className="px-2 py-2.5 text-right"><ChangePill change={live?.change ?? null} changePct={live?.changePct ?? s.changePct} /></td>
                      <td className="num hidden px-2 py-2.5 text-right text-xs text-muted-foreground sm:table-cell">{(Number(live?.volume ?? s.volume ?? 0) / 1e5).toFixed(1)}L</td>
                      <td className="num hidden px-2 py-2.5 text-right text-xs text-muted-foreground md:table-cell">₹{formatCompactINR(s.mcapCr * 1e7)}</td>
                      <td className="hidden px-2 py-2.5 pr-4 text-right text-xs text-muted-foreground lg:table-cell">{s.sector}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {sorted.length === 0 && !isLoading && <EmptyState icon="search" title="No stocks match" body="Try a different name or clear the sector filter." />}
          </div>
        </div>
      )}

      {/* ================= 52 WEEK ================= */}
      {tab === '52w' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardContent className="p-5">
              <h3 className="mb-4 flex items-center gap-2 font-bold"><TrendingUp className="h-4 w-4 text-up" /> Near 52-Week High</h3>
              <StockRows rows={ex?.nearHigh ?? []} labelKey={r => `${((Number(r.ltp ?? 0) / Number(r.high52 ?? 1) - 1) * 100).toFixed(1)}% from high`} />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5">
              <h3 className="mb-4 flex items-center gap-2 font-bold"><TrendingDown className="h-4 w-4 text-down" /> Near 52-Week Low</h3>
              <StockRows rows={ex?.nearLow ?? []} labelKey={r => `${((Number(r.ltp ?? 0) / Number(r.low52 ?? 1) - 1) * 100).toFixed(1)}% above low`} />
            </CardContent>
          </Card>
        </div>
      )}

      {/* ================= SECTORS ================= */}
      {tab === 'sectors' && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {(ex?.sectors ?? []).map(s => (
            <button key={s.sector} onClick={() => { setSectorFilter(s.sector); setTab('all') }} className="glass glass-hover rounded-2xl p-5 text-left">
              <div className="flex items-center justify-between">
                <h3 className="font-bold">{s.sector}</h3>
                <span className={cn('num rounded-lg px-2 py-1 text-xs font-bold', s.changePct >= 0 ? 'bg-up/10 text-up' : 'bg-down/10 text-down')}>
                  {s.changePct >= 0 ? '+' : ''}{Number(s.changePct ?? 0).toFixed(2)}%
                </span>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                <span>{s.stocks} stocks</span>
                <span>{s.advancing} advancing · {s.declining} declining</span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className={cn('h-full rounded-full', s.changePct >= 0 ? 'bg-up' : 'bg-down')} style={{ width: `${Math.max(4, Math.min(100, 50 + s.changePct * 25))}%` }} />
              </div>
              <p className="mt-3 text-[11px] text-muted-foreground">Sector m-cap ₹{formatCompactINR(s.mcapCr * 1e7)} <ChevronRight className="ml-1 inline h-3 w-3" /></p>
            </button>
          ))}
        </div>
      )}

      {/* ================= ETFs ================= */}
      {tab === 'etf' && (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="nice-scroll overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/60">
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="py-2.5 pl-4 pr-2 font-semibold">ETF</th>
                  <th className="px-2 py-2.5 text-right font-semibold">NAV / LTP</th>
                  <th className="px-2 py-2.5 text-right font-semibold">Change</th>
                  <th className="hidden px-2 py-2.5 text-right font-semibold sm:table-cell">Tracks</th>
                  <th className="hidden px-2 py-2.5 text-right font-semibold md:table-cell">AUM</th>
                  <th className="hidden px-2 py-2.5 pr-4 text-right font-semibold md:table-cell">Exp. Ratio</th>
                </tr>
              </thead>
              <tbody>
                {(ex?.etfs ?? []).map(e => {
                  const live = liveOf(e.symbol)
                  return (
                    <tr key={e.symbol} className="row-hover cursor-pointer border-b border-border/60 last:border-0" onClick={() => navigate(`/stock/${encodeURIComponent(e.symbol)}`)}>
                      <td className="py-2.5 pl-4 pr-2">
                        <p className="font-semibold">{prettySymbol(e.symbol)}</p>
                        <p className="text-[11px] text-muted-foreground">{e.name}</p>
                      </td>
                      <td className="px-2 py-2.5 text-right"><PriceCell value={live?.ltp ?? e.ltp} className="font-semibold" /></td>
                      <td className="px-2 py-2.5 text-right"><ChangePill change={live?.change ?? null} changePct={live?.changePct ?? e.changePct} /></td>
                      <td className="hidden px-2 py-2.5 text-right text-xs text-muted-foreground sm:table-cell">{e.tracks}</td>
                      <td className="num hidden px-2 py-2.5 text-right text-xs text-muted-foreground md:table-cell">₹{formatCompactINR(e.aumCr * 1e7)}</td>
                      <td className="num hidden px-2 py-2.5 pr-4 text-right text-xs text-muted-foreground md:table-cell">{e.expenseRatio}%</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= GLOBAL ================= */}
      {tab === 'global' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {(ex?.indices ?? []).filter(i => i.kind === 'GLOBAL').map(idx => {
              const live = liveOf(idx.symbol)
              return (
                <button key={idx.symbol} onClick={() => navigate(`/stock/${encodeURIComponent(idx.symbol)}`)} className="glass glass-hover rounded-xl p-4 text-left">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{idx.name}</p>
                  <PriceCell value={live?.ltp ?? idx.ltp} className="mt-1 text-xl font-bold" />
                  <ChangePill change={live?.change ?? idx.change} changePct={live?.changePct ?? idx.changePct} className="mt-0.5 block" />
                </button>
              )
            })}
          </div>
          <div>
            <h3 className="mb-3 font-bold">US Mega-caps (USD)</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {(ex?.usStocks ?? []).map(s => {
                const live = liveOf(s.symbol)
                return (
                  <button key={s.symbol} onClick={() => navigate(`/stock/${encodeURIComponent(s.symbol)}`)} className="glass glass-hover rounded-xl p-4 text-left">
                    <div className="flex items-center gap-2">
                      <CompanyLogo symbol={s.symbol} name={s.name} size={22} rounded="rounded-md" />
                      <p className="font-extrabold">{s.symbol}</p>
                    </div>
                    <p className="truncate text-[11px] text-muted-foreground">{s.name}</p>
                    <PriceCell value={live?.ltp ?? s.ltp} format="usd" className="mt-1.5 block text-base font-bold" />
                    <ChangePill change={live?.change ?? null} changePct={live?.changePct ?? s.changePct} currency="USD" className="mt-0.5 block" />
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function MoverList({ title, icon, rows, liveOf }: { title: string; icon: React.ReactNode; rows: Mover[]; liveOf: (s: string) => any }) {
  return (
    <Card>
      <CardContent className="p-5">
        <h3 className="mb-3 flex items-center gap-2 font-bold">{icon} {title}</h3>
        <div className="space-y-1">
          {rows.map(m => {
            const live = liveOf(m.symbol)
            return (
              <button
                key={m.symbol}
                onClick={() => navigate(`/stock/${encodeURIComponent(m.symbol)}`)}
                className="row-hover flex w-full items-center justify-between rounded-lg px-2 py-2 text-left"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <CompanyLogo symbol={m.symbol} name={m.sector} size={28} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{prettySymbol(m.symbol)}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{m.sector}</p>
                  </div>
                </div>
                <div className="text-right">
                  <PriceCell value={live?.ltp ?? m.ltp} className="text-sm font-bold" />
                  <ChangePill change={live?.change ?? null} changePct={live?.changePct ?? m.changePct} className="block" />
                </div>
              </button>
            )
          })}
          {rows.length === 0 && Array.from({ length: 6 }).map((_, i) => <SkeletonBox key={i} className="h-11 rounded-lg" />)}
        </div>
      </CardContent>
    </Card>
  )
}

function StockRows({ rows, labelKey }: { rows: Array<{ symbol: string; name: string; ltp: number; changePct: number; high52?: number; low52?: number }>; labelKey: (r: any) => string }) {
  if (rows.length === 0) return <div className="py-8 text-center text-xs text-muted-foreground">Loading…</div>
  return (
    <div className="space-y-1">
      {rows.map(r => (
        <button key={r.symbol} onClick={() => navigate(`/stock/${encodeURIComponent(r.symbol)}`)} className="row-hover flex w-full items-center justify-between rounded-lg px-2 py-2 text-left">
          <div className="flex min-w-0 items-center gap-2.5">
            <CompanyLogo symbol={r.symbol} name={r.name} size={28} />
            <div className="min-w-0">
              <p className="text-sm font-semibold">{prettySymbol(r.symbol)}</p>
              <p className="truncate text-[11px] text-muted-foreground">{labelKey(r)}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="num text-sm font-bold">₹{r.ltp.toLocaleString('en-IN')}</p>
            <ChangePill change={null} changePct={r.changePct} />
          </div>
        </button>
      ))}
    </div>
  )
}
