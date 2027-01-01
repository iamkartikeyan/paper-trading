'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { navigate } from '@/lib/hash-router'
import { subscribeSymbols, unsubscribeSymbols } from '@/lib/socket'
import { useLiveStore } from '@/stores/live-store'
import { PriceCell, ChangePill, EmptyState, SkeletonBox } from '../atoms'
import { IndexAreaChart } from '../index-area-chart'
import { QuickTradeButtons } from '../quick-trade-buttons'
import { formatCompactINR, prettySymbol } from '@/lib/format'
import { INDEX_LIST, NSE_COMPANIES, SECTORS } from '@shared/instruments-data'
import { CompanyLogo } from '../company-logo'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import {
  TrendingUp, TrendingDown, BarChart3, Globe2, PieChart,
  Search, ChevronRight, Activity, Landmark, CircleDollarSign, Clock,
} from 'lucide-react'

interface StockRow {
  symbol: string
  name: string
  sector: string
  industry?: string
  mcapClass?: string
  isNifty50?: boolean
  ltp: number
  change: number
  changePct: number
  volume: number
  dayHigh: number
  dayLow: number
  valueCr: number
  mcapCr: number
}

interface HighLowRow {
  symbol: string
  name: string
  sector: string
  ltp: number
  changePct: number
  high52: number
  low52: number
  pctFromHigh: number
  pctAboveLow: number
}

interface IndexRow {
  symbol: string
  name: string
  shortName: string
  kind: string
  country?: string
  ltp: number
  change: number
  changePct: number
  dayHigh: number
  dayLow: number
  prevClose?: number
}

interface ExploreData {
  gainers: StockRow[]
  losers: StockRow[]
  active: StockRow[]
  byValue: StockRow[]
  sectors: Array<{ sector: string; changePct: number; advancing: number; declining: number; unchanged: number; stocks: number; mcapCr: number }>
  breadth: { advances: number; declines: number; unchanged: number; total: number }
  indices: IndexRow[]
  sparklines?: Record<string, number[]>
  nearHigh: HighLowRow[]
  nearLow: HighLowRow[]
  heatmap: Array<{ symbol: string; name: string; sector: string; changePct: number; ltp: number; mcapCr: number }>
  etfs: Array<{ symbol: string; name: string; category: string; tracks: string; aumCr: number; ltp: number; change?: number; changePct: number; expenseRatio: number }>
  usStocks: Array<{ symbol: string; name: string; ltp: number; change?: number; changePct: number }>
  stocks?: StockRow[]
  quality?: 'LIVE' | 'SEED'
  updatedAt?: number
  generatedAt?: number
}

type ScreenerMode = 'all' | 'gainers' | 'losers' | 'active' | 'nearHigh' | 'nearLow'

const TABS = [
  { value: 'overview', label: 'Overview', icon: PieChart },
  { value: 'stocks', label: 'Stocks', icon: BarChart3 },
  { value: 'sectors', label: 'Sectors', icon: Landmark },
  { value: 'etf', label: 'ETFs', icon: CircleDollarSign },
  { value: 'global', label: 'Global', icon: Globe2 },
]

const SCREENER_MODES: Array<{ value: ScreenerMode; label: string }> = [
  { value: 'all', label: 'All by Mkt Cap' },
  { value: 'gainers', label: 'Top Gainers' },
  { value: 'losers', label: 'Top Losers' },
  { value: 'active', label: 'Most Active' },
  { value: 'nearHigh', label: 'Near 52W High' },
  { value: 'nearLow', label: 'Near 52W Low' },
]

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function formatPctLabel(pct: number): string {
  if (Math.abs(pct) < 0.005) return '0.00%'
  return `${pct > 0 ? '▲ +' : '▼ '}${pct.toFixed(2)}%`
}

function formatHeatPct(pct: number): string {
  if (Math.abs(pct) < 0.005) return '0.00%'
  return `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`
}

/** Accessible WCAG AA/AAA heatmap tile palettes (dark text on light tints, white text only on saturated deep fills). */
function heatTileClass(pct: number): string {
  if (pct >= 2.5) return 'bg-emerald-700 text-white border-emerald-800/40 dark:bg-emerald-600 dark:text-white'
  if (pct >= 0.8) return 'bg-emerald-600 text-white border-emerald-700/40 dark:bg-emerald-700/90 dark:text-emerald-50'
  if (pct > 0.05) return 'bg-emerald-100 text-emerald-950 border-emerald-200 dark:bg-emerald-950/75 dark:text-emerald-200 dark:border-emerald-800/60'
  if (pct >= -0.05) return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700'
  if (pct > -0.8) return 'bg-rose-100 text-rose-950 border-rose-200 dark:bg-rose-950/75 dark:text-rose-200 dark:border-rose-800/60'
  if (pct > -2.5) return 'bg-rose-600 text-white border-rose-700/40 dark:bg-rose-700/90 dark:text-rose-50'
  return 'bg-rose-800 text-white border-rose-900/40 dark:bg-rose-600 dark:text-white'
}

/** Proportional flex weight + height based on market-cap tier. */
function mcapTileSize(mcapCr: number): string {
  if (mcapCr >= 400_000) return 'flex-[2.4_1_118px] min-h-[64px]'
  if (mcapCr >= 150_000) return 'flex-[1.7_1_96px] min-h-[56px]'
  if (mcapCr >= 50_000) return 'flex-[1.2_1_82px] min-h-[50px]'
  return 'flex-[1_1_72px] min-h-[46px]'
}

function formatIstTime(ts?: number): string {
  if (!ts) return ''
  return new Date(ts).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function isRealLiveQuote(q: unknown): q is { ltp: number; change: number; changePct: number; volume: number; stale?: boolean; source?: string } {
  if (!q || typeof q !== 'object') return false
  const t = q as { ltp?: number; stale?: boolean; source?: string }
  return Number.isFinite(t.ltp) && (t.ltp ?? 0) > 0 && !t.stale && !String(t.source ?? '').startsWith('sim')
}

export function MarketsView() {
  const [tab, setTab] = useState('overview')
  const [selectedIndexSymbol, setSelectedIndexSymbol] = useState('^NSEI')
  const [screenerMode, setScreenerMode] = useState<ScreenerMode>('all')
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
    staleTime: 30000,
    gcTime: 5 * 60_000,
    placeholderData: prev => prev,
    refetchInterval: 30000,
  })

  useEffect(() => {
    const symbols = [...NSE_COMPANIES.map(c => c.symbol), ...INDEX_LIST.map(i => i.symbol)]
    subscribeSymbols(symbols)
    return () => unsubscribeSymbols(symbols)
  }, [])

  const liveOf = (symbol: string) => {
    const t = quotes[symbol]
    return isRealLiveQuote(t) ? t : undefined
  }

  // Single unified universe derived from /api/market/explore + verified live socket ticks
  const unifiedStocks = useMemo<StockRow[]>(() => {
    const baseList = ex?.stocks ?? []
    return baseList.map(row => {
      const live = isRealLiveQuote(quotes[row.symbol]) ? quotes[row.symbol] : undefined
      if (!live) return row
      const ltp = round2(live.ltp)
      const volume = Number(live.volume ?? row.volume)
      return {
        ...row,
        ltp,
        change: round2(live.change),
        changePct: round2(live.changePct),
        volume,
        valueCr: Math.round(((volume * ltp) / 1e7) * 10) / 10,
      }
    })
  }, [ex, quotes])

  // All derived panels share the exact same unifiedStocks source so numbers never contradict
  const gainers = useMemo(
    () => unifiedStocks.filter(r => r.changePct > 0.005).sort((a, b) => b.changePct - a.changePct),
    [unifiedStocks]
  )

  const losers = useMemo(
    () => unifiedStocks.filter(r => r.changePct < -0.005).sort((a, b) => a.changePct - b.changePct),
    [unifiedStocks]
  )

  const breadth = useMemo(() => {
    if (unifiedStocks.length === 0) return ex?.breadth ?? { advances: 0, declines: 0, unchanged: 0, total: 0 }
    const advances = unifiedStocks.filter(r => r.changePct > 0.005).length
    const declines = unifiedStocks.filter(r => r.changePct < -0.005).length
    return {
      advances,
      declines,
      unchanged: unifiedStocks.length - advances - declines,
      total: unifiedStocks.length,
    }
  }, [unifiedStocks, ex?.breadth])

  // Sector performance recalculated dynamically in sync with unifiedStocks
  const sectorStats = useMemo(() => {
    if (unifiedStocks.length === 0) return ex?.sectors ?? []
    return SECTORS.map(sec => {
      const cos = unifiedStocks.filter(r => r.sector === sec.name)
      const mcapCr = cos.reduce((s, r) => s + r.mcapCr, 0)
      const weightedPct = mcapCr > 0
        ? cos.reduce((s, r) => s + r.changePct * r.mcapCr, 0) / mcapCr
        : 0
      return {
        sector: sec.name,
        changePct: round2(weightedPct),
        advancing: cos.filter(r => r.changePct > 0.005).length,
        declining: cos.filter(r => r.changePct < -0.005).length,
        unchanged: cos.filter(r => Math.abs(r.changePct) <= 0.005).length,
        stocks: cos.length,
        mcapCr,
      }
    })
      .filter(s => s.stocks > 0)
      .sort((a, b) => b.changePct - a.changePct)
  }, [unifiedStocks, ex?.sectors])

  // Group heatmap stocks by sector, ordered by sector market cap (top 80 stocks for crisp overview)
  const sectorHeatmapGroups = useMemo(() => {
    const source = unifiedStocks.length > 0
      ? unifiedStocks
      : (ex?.heatmap ?? []).map(h => ({ ...h, mcapCr: h.mcapCr }))
    const topByMcap = source.slice().sort((a, b) => b.mcapCr - a.mcapCr).slice(0, 84)
    const groups = new Map<string, Array<{ symbol: string; name: string; sector: string; changePct: number; ltp: number; mcapCr: number }>>()
    for (const s of topByMcap) {
      const arr = groups.get(s.sector) ?? []
      arr.push(s)
      groups.set(s.sector, arr)
    }
    const secChangeMap = new Map(sectorStats.map(s => [s.sector, s.changePct]))
    return Array.from(groups.entries())
      .map(([sector, items]) => ({
        sector,
        totalMcap: items.reduce((sum, i) => sum + i.mcapCr, 0),
        changePct: secChangeMap.get(sector) ?? 0,
        items: items.sort((a, b) => b.mcapCr - a.mcapCr),
      }))
      .sort((a, b) => b.totalMcap - a.totalMcap)
  }, [unifiedStocks, ex?.heatmap, sectorStats])

  // Filtered + sorted rows for Stocks screener tab
  const screenerRows = useMemo(() => {
    const highLowLookup = new Map<string, HighLowRow>()
    for (const r of ex?.nearHigh ?? []) highLowLookup.set(r.symbol, r)
    for (const r of ex?.nearLow ?? []) highLowLookup.set(r.symbol, r)

    let list: StockRow[] = [...unifiedStocks]
    if (sectorFilter !== 'All') list = list.filter(s => s.sector === sectorFilter)
    if (q.trim()) {
      const needle = q.trim().toLowerCase()
      list = list.filter(s => s.symbol.toLowerCase().includes(needle) || s.name.toLowerCase().includes(needle))
    }

    switch (screenerMode) {
      case 'gainers':
        return list.filter(s => s.changePct > 0.005).sort((a, b) => b.changePct - a.changePct)
      case 'losers':
        return list.filter(s => s.changePct < -0.005).sort((a, b) => a.changePct - b.changePct)
      case 'active':
        return list.filter(s => s.volume > 0).sort((a, b) => b.volume - a.volume)
      case 'nearHigh': {
        const hiSyms = ex?.nearHigh ?? []
        const bySym = new Map(unifiedStocks.map(s => [s.symbol, s]))
        return hiSyms
          .map(h => bySym.get(h.symbol))
          .filter((x): x is StockRow => !!x)
          .filter(s => sectorFilter === 'All' || s.sector === sectorFilter)
      }
      case 'nearLow': {
        const loSyms = ex?.nearLow ?? []
        const bySym = new Map(unifiedStocks.map(s => [s.symbol, s]))
        return loSyms
          .map(h => bySym.get(h.symbol))
          .filter((x): x is StockRow => !!x)
          .filter(s => sectorFilter === 'All' || s.sector === sectorFilter)
      }
      default:
        return list.sort((a, b) => b.mcapCr - a.mcapCr)
    }
  }, [unifiedStocks, sectorFilter, q, screenerMode, ex?.nearHigh, ex?.nearLow])

  const updatedLabel = ex?.updatedAt ? `Updated ${formatIstTime(ex.updatedAt)} IST` : null

  const openStocksMode = (mode: ScreenerMode, sector = 'All') => {
    setScreenerMode(mode)
    setSectorFilter(sector)
    setTab('stocks')
  }

  return (
    <div className="space-y-5">
      {/* header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">Markets</h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{breadth.total > 0 ? `${breadth.total} tracked NSE stocks` : 'Tracked NSE market universe'}</span>
            {updatedLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-xs font-medium">
                  <Clock className="h-3.5 w-3.5" /> {updatedLabel}
                </span>
              </>
            )}
          </p>
        </div>
        {ex && (
          <MarketBreadthBar
            advances={breadth.advances}
            unchanged={breadth.unchanged}
            declines={breadth.declines}
            total={breadth.total}
          />
        )}
      </div>

      {/* streamlined 5 tabs */}
      <div className="nice-scroll -mx-1 overflow-x-auto pb-1">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="h-auto w-max gap-1 bg-muted/60 p-1">
            {TABS.map(t => (
              <TabsTrigger key={t.value} value={t.value} className="gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] data-[state=active]:bg-card">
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
          {/* benchmark & sector indices with 1D sparklines + selection */}
          {(() => {
            const indianIndices = (ex?.indices ?? []).filter(i => i.kind !== 'GLOBAL').slice(0, 6)
            const activeIndex =
              indianIndices.find(i => i.symbol === selectedIndexSymbol) ??
              indianIndices[0] ??
              null
            const activeLive = activeIndex ? liveOf(activeIndex.symbol) : undefined
            const chartIndex = activeIndex
              ? {
                  symbol: activeIndex.symbol,
                  name: activeIndex.name,
                  shortName: activeIndex.shortName,
                  ltp: activeLive?.ltp ?? activeIndex.ltp,
                  change: activeLive?.change ?? activeIndex.change,
                  changePct: activeLive?.changePct ?? activeIndex.changePct,
                  prevClose: activeIndex.prevClose,
                }
              : null

            return (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {indianIndices.map(idx => {
                    const live = liveOf(idx.symbol)
                    const ltp = live?.ltp ?? idx.ltp
                    const chg = live?.changePct ?? idx.changePct
                    const selected = activeIndex?.symbol === idx.symbol
                    const spark = ex?.sparklines?.[idx.symbol] ?? []
                    return (
                      <button
                        key={idx.symbol}
                        onClick={() => setSelectedIndexSymbol(idx.symbol)}
                        aria-pressed={selected}
                        className={cn(
                          'glass group rounded-xl p-3.5 text-left transition-all',
                          selected
                            ? 'border-primary bg-primary/[0.06] ring-2 ring-primary/45 dark:bg-primary/10'
                            : 'glass-hover hover:border-border/80'
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <p className={cn('truncate text-xs font-semibold', selected ? 'text-foreground' : 'text-muted-foreground')}>
                            {idx.shortName}
                          </p>
                          {selected && (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                          )}
                        </div>
                        <PriceCell value={ltp} format="raw" className="mt-1 text-lg font-bold" />
                        <ChangePill change={live?.change ?? idx.change} changePct={chg} currency="NONE" className="mt-0.5 block" />
                        <IndexTileSparkline points={spark} up={chg >= 0} />
                      </button>
                    )
                  })}
                  {isLoading && Array.from({ length: 6 }).map((_, i) => <SkeletonBox key={i} className="h-28 rounded-xl" />)}
                </div>

                {chartIndex ? (
                  <IndexAreaChart index={chartIndex} />
                ) : isLoading ? (
                  <SkeletonBox className="h-[220px] rounded-2xl sm:h-[320px]" />
                ) : null}
              </>
            )
          })()}

          {/* top gainers & top losers */}
          <div className="grid gap-4 lg:grid-cols-2">
            <MoverList
              title="Top Gainers"
              icon={<TrendingUp className="h-4 w-4 text-up" />}
              rows={gainers.slice(0, 8)}
              loading={isLoading}
              onViewAll={() => openStocksMode('gainers')}
              emptyText="No advancing stocks in this session"
            />
            <MoverList
              title="Top Losers"
              icon={<TrendingDown className="h-4 w-4 text-down" />}
              rows={losers.slice(0, 8)}
              loading={isLoading}
              onViewAll={() => openStocksMode('losers')}
              emptyText="No declining stocks in this session"
            />
          </div>

          {/* sector-grouped, mcap-weighted market heatmap */}
          <Card className="gap-0 py-0">
            <CardContent className="p-4 sm:p-5">
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="flex items-center gap-2 font-bold">
                    <Activity className="h-4 w-4 text-primary" /> Market Heatmap
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">Grouped by sector · Tile size reflects market cap</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-3 w-4 rounded bg-rose-800 dark:bg-rose-600" /> &le;-2.5%
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-3 w-4 rounded border border-rose-200 bg-rose-100 dark:border-rose-800 dark:bg-rose-950" /> Loss
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-3 w-4 rounded border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800" /> Flat
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-3 w-4 rounded border border-emerald-200 bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950" /> Gain
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-3 w-4 rounded bg-emerald-700 dark:bg-emerald-600" /> &ge;+2.5%
                  </span>
                </div>
              </div>

              {isLoading ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {Array.from({ length: 8 }).map((_, i) => <SkeletonBox key={i} className="h-32 rounded-xl" />)}
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {sectorHeatmapGroups.map(group => (
                    <div key={group.sector} className="rounded-xl border border-border/80 bg-muted/25 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <button
                          onClick={() => openStocksMode('all', group.sector)}
                          className="truncate text-xs font-bold text-foreground hover:text-primary"
                        >
                          {group.sector}
                        </button>
                        <span className={cn('num shrink-0 text-xs font-semibold', Math.abs(group.changePct) < 0.005 ? 'text-muted-foreground' : group.changePct > 0 ? 'text-up' : 'text-down')}>
                          {formatPctLabel(group.changePct)}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {group.items.map(item => (
                          <button
                            key={item.symbol}
                            onClick={() => navigate(`/stock/${encodeURIComponent(item.symbol)}`)}
                            className={cn(
                              'flex flex-col justify-between rounded-lg border px-2 py-1.5 text-left transition-all hover:scale-[1.02] hover:ring-2 hover:ring-primary/50',
                              mcapTileSize(item.mcapCr),
                              heatTileClass(item.changePct)
                            )}
                            title={`${item.name} · ₹${item.ltp.toLocaleString('en-IN')} (${formatHeatPct(item.changePct)})`}
                          >
                            <span className="truncate text-[11px] font-bold leading-tight">{prettySymbol(item.symbol)}</span>
                            <span className="num text-[11px] font-semibold leading-tight opacity-95">{formatHeatPct(item.changePct)}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* sectors performance */}
          <Card className="gap-0 py-0">
            <CardContent className="p-4 sm:p-5">
              <div className="mb-3.5 flex items-center justify-between">
                <h3 className="flex items-center gap-2 font-bold">
                  <BarChart3 className="h-4 w-4 text-primary" /> Sector Performance
                </h3>
                <button
                  onClick={() => setTab('sectors')}
                  className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary hover:underline"
                >
                  View all <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="space-y-2.5">
                {sectorStats.map(s => {
                  const flat = Math.abs(s.changePct) < 0.005
                  const up = s.changePct > 0.005
                  const barWidth = Math.min(100, Math.max(4, Math.abs(s.changePct) * 32))
                  return (
                    <button
                      key={s.sector}
                      onClick={() => openStocksMode('all', s.sector)}
                      className="group flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/70"
                    >
                      <span className="w-36 shrink-0 truncate text-sm font-medium group-hover:text-primary sm:w-48">
                        {s.sector}
                      </span>
                      <div className="relative h-4 flex-1 overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all',
                            flat ? 'bg-slate-400/50' : up ? 'bg-up' : 'bg-down'
                          )}
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                      <span className={cn('num w-20 shrink-0 text-right text-xs font-semibold', flat ? 'text-muted-foreground' : up ? 'text-up' : 'text-down')}>
                        {formatPctLabel(s.changePct)}
                      </span>
                      <span className="num hidden w-24 shrink-0 text-right text-xs font-medium text-muted-foreground sm:inline-block">
                        <span className="text-up">{s.advancing}▲</span> · <span className="text-down">{s.declining}▼</span>
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50 group-hover:text-foreground" />
                    </button>
                  )
                })}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ================= UNIFIED STOCKS SCREENER ================= */}
      {tab === 'stocks' && (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="flex flex-col gap-2.5 border-b border-border p-3.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${breadth.total || 170}+ NSE stocks…`} className="pl-9" />
              </div>
              <div className="nice-scroll flex gap-1 overflow-x-auto">
                {SCREENER_MODES.map(m => (
                  <button
                    key={m.value}
                    onClick={() => setScreenerMode(m.value)}
                    className={cn(
                      'shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors',
                      screenerMode === m.value ? 'bg-primary text-primary-foreground' : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="nice-scroll flex gap-1 overflow-x-auto">
              <button onClick={() => setSectorFilter('All')} className={cn('shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors', sectorFilter === 'All' ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted')}>
                All sectors
              </button>
              {SECTORS.map(s => (
                <button key={s.name} onClick={() => setSectorFilter(s.name)} className={cn('shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors', sectorFilter === s.name ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted')}>
                  {s.name}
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
                  <th className="hidden px-2 py-2.5 text-right font-semibold lg:table-cell">Sector</th>
                  <th className="px-2 py-2.5 pr-4 text-right font-semibold">Trade</th>
                </tr>
              </thead>
              <tbody>
                {screenerRows.slice(0, 180).map(s => (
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
                    <td className="px-2 py-2.5 text-right"><PriceCell value={s.ltp} className="font-semibold" /></td>
                    <td className="px-2 py-2.5 text-right"><ChangePill change={s.change} changePct={s.changePct} /></td>
                    <td className="num hidden px-2 py-2.5 text-right text-xs text-muted-foreground sm:table-cell">
                      {s.volume > 0 ? `${(s.volume / 1e5).toFixed(1)}L` : '—'}
                    </td>
                    <td className="num hidden px-2 py-2.5 text-right text-xs text-muted-foreground md:table-cell">₹{formatCompactINR(s.mcapCr * 1e7)}</td>
                    <td className="hidden px-2 py-2.5 text-right text-xs text-muted-foreground lg:table-cell">{s.sector}</td>
                    <td className="py-2.5 pl-2 pr-4 text-right">
                      <QuickTradeButtons symbol={s.symbol} compact className="justify-end" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {screenerRows.length === 0 && !isLoading && <EmptyState icon="search" title="No stocks match" body="Try a different filter or clear the search query." />}
          </div>
        </div>
      )}

      {/* ================= SECTORS ================= */}
      {tab === 'sectors' && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {sectorStats.map(s => {
            const flat = Math.abs(s.changePct) < 0.005
            const up = s.changePct > 0.005
            return (
              <button
                key={s.sector}
                onClick={() => openStocksMode('all', s.sector)}
                className="glass glass-hover group rounded-2xl p-4 text-left transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold group-hover:text-primary">{s.sector}</h3>
                  <span className={cn('num rounded-lg px-2 py-1 text-xs font-semibold', flat ? 'bg-muted text-muted-foreground' : up ? 'bg-up/12 text-up' : 'bg-down/12 text-down')}>
                    {formatPctLabel(s.changePct)}
                  </span>
                </div>
                <div className="mt-2.5 flex items-center justify-between text-xs text-muted-foreground">
                  <span>{s.stocks} stocks</span>
                  <span className="num font-medium">
                    <span className="text-up">{s.advancing}▲ advancing</span> · <span className="text-down">{s.declining}▼ declining</span>
                  </span>
                </div>
                <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn('h-full rounded-full', flat ? 'bg-slate-400/50' : up ? 'bg-up' : 'bg-down')}
                    style={{ width: `${Math.max(5, Math.min(100, Math.abs(s.changePct) * 35))}%` }}
                  />
                </div>
                <p className="mt-2.5 flex items-center justify-between text-xs text-muted-foreground">
                  <span>Sector m-cap ₹{formatCompactINR(s.mcapCr * 1e7)}</span>
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60 group-hover:text-foreground" />
                </p>
              </button>
            )
          })}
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
                      <td className="px-2 py-2.5 text-right"><ChangePill change={live?.change ?? e.change ?? null} changePct={live?.changePct ?? e.changePct} /></td>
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
                  <p className="text-xs font-semibold text-muted-foreground">{idx.shortName}</p>
                  <PriceCell value={live?.ltp ?? idx.ltp} format="raw" className="mt-1 text-xl font-bold" />
                  <ChangePill change={live?.change ?? idx.change} changePct={live?.changePct ?? idx.changePct} currency="NONE" className="mt-0.5 block" />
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
                    <p className="mt-1 truncate text-xs text-muted-foreground">{s.name}</p>
                    <PriceCell value={live?.ltp ?? s.ltp} format="usd" className="mt-1.5 block text-base font-bold" />
                    <ChangePill change={live?.change ?? s.change ?? null} changePct={live?.changePct ?? s.changePct} currency="USD" className="mt-0.5 block" />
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

function MoverList({
  title,
  icon,
  rows,
  loading,
  onViewAll,
  emptyText,
}: {
  title: string
  icon: React.ReactNode
  rows: StockRow[]
  loading?: boolean
  onViewAll: () => void
  emptyText: string
}) {
  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="flex items-center gap-2 font-bold">{icon} {title}</h3>
          <button onClick={onViewAll} className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary hover:underline">
            View all <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="space-y-1">
          {rows.map(m => (
            <div
              key={m.symbol}
              role="button"
              tabIndex={0}
              onClick={() => navigate(`/stock/${encodeURIComponent(m.symbol)}`)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(`/stock/${encodeURIComponent(m.symbol)}`) } }}
              className="row-hover group flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-2 text-left transition-colors"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <CompanyLogo symbol={m.symbol} name={m.name} size={30} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold group-hover:text-foreground">{prettySymbol(m.symbol)}</p>
                  <p className="truncate text-xs text-muted-foreground">{m.name}</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2.5 text-right">
                <QuickTradeButtons symbol={m.symbol} compact hoverOnly />
                <div>
                  <PriceCell value={m.ltp} className="text-sm font-bold" />
                  <ChangePill change={m.change} changePct={m.changePct} className="block" />
                </div>
                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/40 group-hover:text-foreground" />
              </div>
            </div>
          ))}
          {loading && rows.length === 0 && Array.from({ length: 6 }).map((_, i) => <SkeletonBox key={i} className="h-12 rounded-lg" />)}
          {!loading && rows.length === 0 && (
            <p className="py-6 text-center text-xs text-muted-foreground">{emptyText}</p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function IndexTileSparkline({ points, up }: { points: number[]; up: boolean }) {
  if (!points || points.length < 2) {
    return <div className="mt-2 h-6 w-full" aria-hidden="true" />
  }
  const w = 96
  const h = 24
  const pad = 2
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  const coords = points.map((v, i) => {
    const x = (i / (points.length - 1)) * w
    const y = h - pad - ((v - min) / span) * (h - pad * 2)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  const linePath = coords.join(' ')
  const areaPath = `0,${h} ${linePath} ${w},${h}`
  const strokeCls = up ? 'stroke-up' : 'stroke-down'
  const fillCls = up ? 'fill-up/15' : 'fill-down/15'
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="mt-2 h-6 w-full overflow-visible" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={areaPath} className={fillCls} />
      <polyline points={linePath} fill="none" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={strokeCls} />
    </svg>
  )
}

function MarketBreadthBar({
  advances,
  unchanged,
  declines,
  total,
}: {
  advances: number
  unchanged: number
  declines: number
  total: number
}) {
  const [showTip, setShowTip] = useState(false)
  const safeTotal = total > 0 ? total : Math.max(1, advances + unchanged + declines)
  const advPct = (advances / safeTotal) * 100
  const unchPct = (unchanged / safeTotal) * 100
  const decPct = (declines / safeTotal) * 100
  const tipText = `Advancing: ${advances} (${advPct.toFixed(1)}%) · Unchanged: ${unchanged} (${unchPct.toFixed(1)}%) · Declining: ${declines} (${decPct.toFixed(1)}%) of ${total} stocks`

  return (
    <div
      className="relative w-full sm:w-80"
      onMouseEnter={() => setShowTip(true)}
      onMouseLeave={() => setShowTip(false)}
      onFocus={() => setShowTip(true)}
      onBlur={() => setShowTip(false)}
      tabIndex={0}
      aria-label={tipText}
      title={tipText}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs font-semibold">
        <span className="num text-up">▲ {advances} advancing</span>
        {unchanged > 0 && <span className="num text-muted-foreground">{unchanged} flat</span>}
        <span className="num text-down">▼ {declines} declining</span>
      </div>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted ring-1 ring-border/60">
        {advPct > 0 && (
          <div className="h-full bg-emerald-700 transition-all dark:bg-emerald-500" style={{ width: `${advPct}%` }} />
        )}
        {unchPct > 0 && (
          <div className="h-full bg-slate-400 transition-all dark:bg-slate-500" style={{ width: `${unchPct}%` }} />
        )}
        {decPct > 0 && (
          <div className="h-full bg-rose-700 transition-all dark:bg-rose-500" style={{ width: `${decPct}%` }} />
        )}
      </div>
      {showTip && (
        <div
          role="tooltip"
          className="absolute right-0 top-full z-20 mt-1.5 w-max max-w-xs rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground shadow-md"
        >
          <span className="font-semibold text-up">▲ {advances}</span> ({advPct.toFixed(1)}%) ·{' '}
          <span className="font-semibold text-muted-foreground">{unchanged} flat</span> ({unchPct.toFixed(1)}%) ·{' '}
          <span className="font-semibold text-down">▼ {declines}</span> ({decPct.toFixed(1)}%)
        </div>
      )}
    </div>
  )
}
