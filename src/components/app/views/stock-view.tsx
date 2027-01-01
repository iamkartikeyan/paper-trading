'use client'

/**
 * Unified instrument detail page for equities, indices, and ETFs.
 * Backed 100% by real live engine quotes, real historical OHLCV candles,
 * and cached Yahoo company fundamentals.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { navigate, useHashRoute } from '@/lib/hash-router'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { subscribeSymbols } from '@/lib/socket'
import { CandleChart, TIMEFRAMES, type Timeframe } from '../candle-chart'
import { OrderPanel } from '../order-panel'
import { WatchlistStarButton } from '../watchlist-star-button'
import { SkeletonBox, ChangePill as Pill, PriceCell } from '../atoms'
import { formatINR, formatQty, formatSymbolMoney, prettySymbol, timeAgo } from '@/lib/format'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { COMPANY_MAP, ETF_MAP } from '@shared/instruments-data'
import { INDEX_META, isIndexSymbol } from '@shared/universe'
import { getMarketStatus } from '@shared/market-hours'
import { CompanyLogo } from '../company-logo'
import { cn } from '@/lib/utils'
import {
  GitCompareArrows, Newspaper, Gauge, BarChart3, ReceiptIndianRupee,
  Layers, ArrowUp, ArrowDown, ChevronRight, ExternalLink, LayoutGrid,
} from 'lucide-react'

function compactBig(n: number | null | undefined, isUSD = false): string {
  if (n == null || !Number.isFinite(n) || n <= 0) return ''
  if (isUSD) {
    if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`
    if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`
    if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`
    return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
  }
  if (n >= 1e12) return `₹${(n / 1e12).toFixed(2)}T`
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)}Cr`
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)}L`
  return `₹${formatINR(n, { decimals: 0 })}`
}

function isValidTimeframe(x: string | null): x is Timeframe {
  return !!x && (TIMEFRAMES as readonly string[]).includes(x.toLowerCase())
}

interface StockDetail {
  symbol: string
  kind?: 'INDEX' | 'EQUITY' | 'ETF'
  index?: { name: string; exchange: string } | null
  company: {
    name: string
    sector: string
    industry: string
    mcapCr: number
    mcapClass: string
    isNifty50: boolean
  } | null
  etf?: { name: string; category: string; tracks: string; aumCr: number; expenseRatio: number } | null
  quote: {
    ltp: number
    change: number
    changePct: number
    open: number
    dayHigh: number
    dayLow: number
    prevClose: number
    volume: number
  } | null
  week52: { high: number; low: number } | null
  returns: {
    d1: number | null
    w1: number | null
    m1: number | null
    m6: number | null
    y1: number | null
    y5: number | null
  } | null
  fundamentals: {
    marketCapCr: number | null
    pe: number | null
    pb: number | null
    eps: number | null
    bookValue: number | null
    beta: number | null
    roe: number | null
    roa: number | null
    debtToEquity: number | null
    dividendYield: number | null
    profitMarginPct: number | null
    ebitdaMarginPct: number | null
    revenueCr: number | null
  } | null
  financials: {
    currency: string
    annual: Array<{ period: string; revenueCr: number; netIncomeCr: number | null; marginPct: number | null }>
    quarters: Array<{ period: string; revenueCr: number; netIncomeCr: number | null; marginPct: number | null }>
  } | null
  shareholding: {
    promotersPct: number
    institutionsPct: number
    publicPct: number
    institutionsCount: number | null
    source: 'yahoo' | 'reference'
  } | null
  analystTrend: {
    strongBuy: number
    buy: number
    hold: number
    sell: number
    strongSell: number
  } | null
  targetMeanPrice: number | null
  profile: {
    description: string
    website: string | null
    employees: number | null
  } | null
  peers: Array<{ symbol: string; name: string; ltp: number; changePct: number; pe: number; mcapCr: number }>
  constituents: Array<{ symbol: string; name: string; sector: string; ltp: number; changePct: number; mcapCr: number }>
  technicals: {
    sma20: number | null
    sma50: number | null
    sma200: number | null
    rsi: number | null
    macd: number | null
    macdSignal: number | null
    macdHist: number | null
    avgVolume: number | null
    vwap20: number | null
    trend: string
    signal: string
  } | null
  news: Array<{ id: string; headline: string; summary: string; source: string; publishedAt: number | string; sentiment: string }>
}

export function StockView({ symbol }: { symbol: string }) {
  const route = useHashRoute()
  const orderPanelRef = useRef<HTMLDivElement>(null)
  const [requestedSide, setRequestedSide] = useState<{ side: 'BUY' | 'SELL'; seq: number } | null>(null)
  const [finView, setFinView] = useState<'quarters' | 'annual'>('quarters')

  const urlTf = route.query.get('tf')?.toLowerCase() ?? null
  const timeframe: Timeframe = isValidTimeframe(urlTf) ? urlTf : '1y'
  const setTimeframe = (nextTf: Timeframe) => {
    navigate(`/stock/${encodeURIComponent(symbol)}?tf=${encodeURIComponent(nextTf)}`, { replace: true })
  }

  const tick = useLiveStore(s => s.quotes[symbol] ?? null)
  const connection = useLiveStore(s => s.connection)
  const storeMarketOpen = useLiveStore(s => s.marketOpen)
  const marketOpen = useMemo(() => storeMarketOpen || getMarketStatus().isOpen, [storeMarketOpen])

  const { data: quoteRes } = useQuery({
    queryKey: ['quote', symbol],
    queryFn: () => api<any>(`/api/market/quote/${encodeURIComponent(symbol)}`),
    refetchInterval: marketOpen ? (connection === 'CONNECTED' ? 30000 : 8000) : false,
    retry: 1,
  })

  const { data: detail, isLoading: detailLoading } = useQuery<StockDetail>({
    queryKey: ['stock-detail', symbol],
    queryFn: async () => {
      const res = await fetch(`/api/market/stock/${encodeURIComponent(symbol)}`)
      if (!res.ok) throw new Error('detail failed')
      return res.json()
    },
    staleTime: 60000,
    retry: 1,
  })

  useEffect(() => {
    subscribeSymbols([symbol])
  }, [symbol])

  const q = tick ?? quoteRes?.quote ?? detail?.quote ?? null
  const company = COMPANY_MAP.get(symbol)
  const etf = ETF_MAP.get(symbol)
  const isIndex = isIndexSymbol(symbol) || symbol.startsWith('^')
  const isEtf = !!etf || symbol.includes('BEES') || symbol.includes('ETF')
  const isINR = symbol.endsWith('.NS') || symbol.endsWith('.BO') || symbol.startsWith('^')
  const currency: 'INR' | 'USD' = isINR ? 'INR' : 'USD'
  const meta = detail?.company

  const exchangeTag =
    symbol.endsWith('.BO') || symbol === '^BSESN'
      ? 'BSE'
      : symbol.endsWith('.NS') || symbol.startsWith('^NSE') || symbol.startsWith('^CNX') || symbol === '^INDIAVIX'
        ? 'NSE'
        : (company?.exchange ?? (isINR ? 'NSE' : 'US'))

  const typeSubtitle = isIndex
    ? `${exchangeTag} Index`
    : isEtf
      ? `${exchangeTag} ETF${etf?.tracks ? ` · Tracks ${etf.tracks}` : ''}`
      : meta?.sector
        ? `${exchangeTag} · ${meta.sector}${meta.industry ? ` · ${meta.industry}` : ''}`
        : `${exchangeTag} Equity`

  const displayName = isIndex
    ? (INDEX_META[symbol]?.label ?? detail?.index?.name ?? q?.name ?? prettySymbol(symbol).replace(/^\^/, ''))
    : (meta?.name ?? etf?.name ?? company?.name ?? q?.name ?? prettySymbol(symbol))

  const triggerOrderSide = (side: 'BUY' | 'SELL') => {
    setRequestedSide(prev => ({ side, seq: (prev?.seq ?? 0) + 1 }))
    orderPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  const formatVal = (v: number) => (isIndex ? formatINR(v) : isINR ? `₹${formatINR(v)}` : `$${v.toFixed(2)}`)
  const tickTs = q?.ts ?? quoteRes?.lastTickAt ?? null
  const updatedTimeIST = tickTs
    ? new Date(tickTs).toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : null

  const ltpNum = q?.ltp != null ? Number(q.ltp) : null
  const dayLow = q?.dayLow != null && Number(q.dayLow) > 0 ? Number(q.dayLow) : null
  const dayHigh = q?.dayHigh != null && Number(q.dayHigh) > 0 ? Number(q.dayHigh) : null
  const w52Low = detail?.week52?.low ?? q?.fiftyTwoWeekLow ?? null
  const w52High = detail?.week52?.high ?? q?.fiftyTwoWeekHigh ?? null

  const sessionStats: Array<{ label: string; value: string }> = []
  if (q?.open != null && Number(q.open) > 0) sessionStats.push({ label: 'Open', value: formatVal(Number(q.open)) })
  if (q?.prevClose != null && Number(q.prevClose) > 0) sessionStats.push({ label: 'Prev close', value: formatVal(Number(q.prevClose)) })
  if (!isIndex && q?.volume != null && Number(q.volume) > 0) sessionStats.push({ label: 'Volume', value: formatQty(Number(q.volume)) })
  if (detail?.fundamentals?.marketCapCr) {
    const mc = compactBig(detail.fundamentals.marketCapCr * 1e7, !isINR)
    if (mc) sessionStats.push({ label: 'Market cap', value: mc })
  }
  if (!isIndex && meta?.mcapClass) sessionStats.push({ label: 'Segment', value: `${meta.mcapClass[0]}${meta.mcapClass.slice(1).toLowerCase()} cap` })
  if (!isIndex && detail?.fundamentals?.pe != null) {
    sessionStats.push({ label: 'P/E (TTM)', value: Number(detail.fundamentals.pe).toFixed(2) })
  }

  const changeVal = Number(q?.change ?? 0)
  const changePctVal = Number(q?.changePct ?? 0)
  const isUp = changeVal >= 0

  const returnItems = detail?.returns
    ? (
        [
          ['1D', detail.returns.d1],
          ['1W', detail.returns.w1],
          ['1M', detail.returns.m1],
          ['6M', detail.returns.m6],
          ['1Y', detail.returns.y1],
          ['5Y', detail.returns.y5],
        ] as Array<[string, number | null]>
      ).filter(([, val]) => val != null && Number.isFinite(val))
    : []

  const defaultTab = isIndex
    ? (detail?.constituents?.length ? 'constituents' : 'technicals')
    : 'overview'

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      {/* ============ Header ============ */}
      <div className="glass rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <CompanyLogo symbol={symbol} name={displayName} size={44} rounded="rounded-xl" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight sm:text-3xl">
                    {displayName}
                  </h1>
                  <span className="rounded-md border border-border bg-muted/70 px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                    {exchangeTag}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs font-medium text-muted-foreground">{typeSubtitle}</p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-baseline gap-3">
              {!q ? (
                <SkeletonBox className="h-10 w-44" />
              ) : (
                <>
                  <div className="num font-[family-name:var(--font-display)] text-3xl font-bold tracking-tight sm:text-4xl">
                    {formatVal(Number(q.ltp))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn('num inline-flex items-center gap-1 text-sm font-semibold', isUp ? 'text-up' : 'text-down')}>
                      {isUp ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                      {isUp ? '+' : '-'}{formatVal(Math.abs(changeVal))} ({isUp ? '+' : ''}{changePctVal.toFixed(2)}%)
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {updatedTimeIST ? `Updated ${updatedTimeIST} IST` : ''}
                      {!marketOpen ? `${updatedTimeIST ? ' · ' : ''}Market closed` : ''}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {!isIndex ? (
              <>
                <Button
                  size="sm"
                  onClick={() => triggerOrderSide('BUY')}
                  className="h-9 bg-primary px-4 text-xs font-bold text-[#042016] hover:bg-[#00B386]"
                >
                  Buy
                </Button>
                <Button
                  size="sm"
                  onClick={() => triggerOrderSide('SELL')}
                  className="h-9 bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-700"
                >
                  Sell
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                onClick={() => navigate(`/option-chain?symbol=${encodeURIComponent(symbol)}`)}
                className="gradient-primary h-9 gap-1.5 px-4 text-xs font-semibold"
              >
                <Layers className="h-3.5 w-3.5" /> Open option chain
              </Button>
            )}
            <WatchlistStarButton symbol={symbol} label={displayName} showLabel className="h-9" />
          </div>
        </div>

        {/* Visual Day & 52W Price Range Bars */}
        {(dayLow != null && dayHigh != null) || (w52Low != null && w52High != null) ? (
          <div className="mt-4 grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
            {dayLow != null && dayHigh != null && ltpNum != null && (
              <RangeSliderBar label="Today's range" low={dayLow} high={dayHigh} current={ltpNum} formatVal={formatVal} />
            )}
            {w52Low != null && w52High != null && ltpNum != null && (
              <RangeSliderBar label="52-week range" low={Number(w52Low)} high={Number(w52High)} current={ltpNum} formatVal={formatVal} />
            )}
          </div>
        ) : null}

        {/* Real Historical Returns Strip */}
        {returnItems.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-border/70 pt-3">
            {returnItems.map(([label, val]) => {
              const v = Number(val)
              const flat = Math.abs(v) < 0.005
              const up = v > 0.005
              return (
                <div key={label} className="flex items-center gap-1.5 rounded-lg bg-muted/60 px-2.5 py-1 text-xs">
                  <span className="font-medium text-muted-foreground">{label}</span>
                  <span className={cn('num font-semibold', flat ? 'text-muted-foreground' : up ? 'text-up' : 'text-down')}>
                    {flat ? '0.00%' : `${up ? '▲ +' : '▼ '}${v.toFixed(2)}%`}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* ============ Chart + Research + Right Rail ============ */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_340px]">
        {/* Left: CandleChart + Real Tabs */}
        <div className="min-w-0 space-y-4">
          <CandleChart
            symbol={symbol}
            label={displayName}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            marketOpen={marketOpen}
            currency={currency}
            livePrice={ltpNum}
            changePct={q?.changePct != null ? Number(q.changePct) : null}
          />

          {detail && (
            <Tabs key={`${symbol}:${defaultTab}`} defaultValue={defaultTab}>
              <TabsList className="nice-scroll h-auto w-max max-w-full gap-1 overflow-x-auto bg-muted/60 p-1">
                {!isIndex && !isEtf && (
                  <>
                    <TabsTrigger value="overview" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs data-[state=active]:bg-card">
                      <BarChart3 className="h-3.5 w-3.5" /> Fundamentals
                    </TabsTrigger>
                    {detail.financials && (
                      <TabsTrigger value="financials" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs data-[state=active]:bg-card">
                        <ReceiptIndianRupee className="h-3.5 w-3.5" /> Financials
                      </TabsTrigger>
                    )}
                  </>
                )}
                {isIndex && detail.constituents.length > 0 && (
                  <TabsTrigger value="constituents" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs data-[state=active]:bg-card">
                    <LayoutGrid className="h-3.5 w-3.5" /> Constituents ({detail.constituents.length})
                  </TabsTrigger>
                )}
                {isEtf && detail.etf && (
                  <TabsTrigger value="overview" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs data-[state=active]:bg-card">
                    <BarChart3 className="h-3.5 w-3.5" /> ETF Info
                  </TabsTrigger>
                )}
                {detail.technicals && (
                  <TabsTrigger value="technicals" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs data-[state=active]:bg-card">
                    <Gauge className="h-3.5 w-3.5" /> Technicals
                  </TabsTrigger>
                )}
                {!isIndex && detail.peers.length > 0 && (
                  <TabsTrigger value="peers" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs data-[state=active]:bg-card">
                    <GitCompareArrows className="h-3.5 w-3.5" /> Peers
                  </TabsTrigger>
                )}
                <TabsTrigger value="news" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs data-[state=active]:bg-card">
                  <Newspaper className="h-3.5 w-3.5" /> News
                </TabsTrigger>
              </TabsList>

              {/* ---- EQUITY FUNDAMENTALS & PROFILE ---- */}
              {!isIndex && !isEtf && (
                <TabsContent value="overview" className="mt-3 space-y-4">
                  {detail.fundamentals && (
                    <Card className="gap-0 py-0">
                      <CardContent className="p-4 sm:p-5">
                        <h3 className="mb-3 text-sm font-bold">Valuation & Ratios</h3>
                        <div className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-3 lg:grid-cols-4">
                          {detail.fundamentals.marketCapCr != null && (
                            <Stat label="Market cap" value={compactBig(detail.fundamentals.marketCapCr * 1e7, !isINR)} />
                          )}
                          {detail.fundamentals.pe != null && (
                            <Stat label="P/E (TTM)" value={detail.fundamentals.pe.toFixed(2)} />
                          )}
                          {detail.fundamentals.pb != null && (
                            <Stat label="P/B ratio" value={detail.fundamentals.pb.toFixed(2)} />
                          )}
                          {detail.fundamentals.eps != null && (
                            <Stat label="EPS (TTM)" value={formatVal(detail.fundamentals.eps)} />
                          )}
                          {detail.fundamentals.bookValue != null && (
                            <Stat label="Book value" value={formatVal(detail.fundamentals.bookValue)} />
                          )}
                          {detail.fundamentals.roe != null && (
                            <Stat label="ROE" value={`${detail.fundamentals.roe.toFixed(1)}%`} />
                          )}
                          {detail.fundamentals.roa != null && (
                            <Stat label="ROA" value={`${detail.fundamentals.roa.toFixed(1)}%`} />
                          )}
                          {detail.fundamentals.debtToEquity != null && (
                            <Stat label="Debt / Equity" value={`${detail.fundamentals.debtToEquity.toFixed(2)}x`} />
                          )}
                          {detail.fundamentals.dividendYield != null && detail.fundamentals.dividendYield > 0 && (
                            <Stat label="Dividend yield" value={`${detail.fundamentals.dividendYield.toFixed(2)}%`} />
                          )}
                          {detail.fundamentals.profitMarginPct != null && (
                            <Stat label="Profit margin" value={`${detail.fundamentals.profitMarginPct.toFixed(1)}%`} />
                          )}
                          {detail.fundamentals.ebitdaMarginPct != null && (
                            <Stat label="EBITDA margin" value={`${detail.fundamentals.ebitdaMarginPct.toFixed(1)}%`} />
                          )}
                          {detail.fundamentals.beta != null && (
                            <Stat label="Beta" value={detail.fundamentals.beta.toFixed(2)} />
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  {/* Real Analyst Consensus & Shareholding side-by-side */}
                  {(detail.analystTrend || detail.shareholding) && (
                    <div className="grid gap-4 md:grid-cols-2">
                      {detail.analystTrend && <AnalystConsensusCard trend={detail.analystTrend} target={detail.targetMeanPrice} current={ltpNum} formatVal={formatVal} />}
                      {detail.shareholding && <ShareholdingCard sh={detail.shareholding} />}
                    </div>
                  )}

                  {/* Real Business Profile */}
                  {detail.profile?.description && (
                    <Card className="gap-0 py-0">
                      <CardContent className="p-4 sm:p-5">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-bold">About {displayName}</h3>
                          <div className="flex items-center gap-3 text-xs text-muted-foreground">
                            {detail.profile.employees && (
                              <span>{detail.profile.employees.toLocaleString('en-IN')} employees</span>
                            )}
                            {detail.profile.website && (
                              <a
                                href={detail.profile.website}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-[#007556] hover:underline dark:text-primary"
                              >
                                Website <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>
                        <p className="text-sm leading-relaxed text-muted-foreground [text-wrap:pretty]">
                          {detail.profile.description}
                        </p>
                      </CardContent>
                    </Card>
                  )}
                </TabsContent>
              )}

              {/* ---- ETF OVERVIEW ---- */}
              {isEtf && detail.etf && (
                <TabsContent value="overview" className="mt-3">
                  <Card className="gap-0 py-0">
                    <CardContent className="p-4 sm:p-5">
                      <h3 className="mb-3 text-sm font-bold">Fund Profile</h3>
                      <div className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
                        <Stat label="Category" value={detail.etf.category} />
                        <Stat label="Benchmark" value={detail.etf.tracks} />
                        <Stat label="AUM" value={compactBig(detail.etf.aumCr * 1e7)} />
                        <Stat label="Expense ratio" value={`${detail.etf.expenseRatio}%`} />
                      </div>
                    </CardContent>
                  </Card>
                </TabsContent>
              )}

              {/* ---- REAL FINANCIAL STATEMENTS ---- */}
              {detail.financials && (
                <TabsContent value="financials" className="mt-3">
                  <Card className="gap-0 py-0">
                    <CardContent className="p-4 sm:p-5">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold">Revenue & Net Profit ({detail.financials.currency} Cr)</h3>
                          <p className="text-xs text-muted-foreground">Reported income statement history</p>
                        </div>
                        <div className="inline-flex rounded-lg bg-muted/70 p-1">
                          {(['quarters', 'annual'] as const).map(mode => (
                            <button
                              key={mode}
                              onClick={() => setFinView(mode)}
                              className={cn(
                                'rounded-md px-3 py-1 text-xs font-semibold capitalize transition-colors',
                                finView === mode ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                              )}
                            >
                              {mode}
                            </button>
                          ))}
                        </div>
                      </div>

                      {(() => {
                        const rows =
                          finView === 'quarters'
                            ? detail.financials!.quarters.length > 0
                              ? detail.financials!.quarters
                              : detail.financials!.annual
                            : detail.financials!.annual.length > 0
                              ? detail.financials!.annual
                              : detail.financials!.quarters
                        const maxRev = Math.max(1, ...rows.map(r => r.revenueCr))
                        return (
                          <div className="space-y-4">
                            {/* Clean visual bar comparison */}
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
                              {rows.map(r => {
                                const revPct = Math.max(8, (r.revenueCr / maxRev) * 100)
                                const patPct =
                                  r.netIncomeCr != null && r.netIncomeCr > 0
                                    ? Math.max(4, (r.netIncomeCr / maxRev) * 100)
                                    : 0
                                return (
                                  <div key={r.period} className="rounded-xl border border-border/80 bg-muted/20 p-3">
                                    <div className="flex h-24 items-end gap-1.5">
                                      <div className="flex flex-1 flex-col items-center justify-end h-full">
                                        <div className="w-full rounded-t bg-slate-500/75 dark:bg-slate-400/75" style={{ height: `${revPct}%` }} />
                                      </div>
                                      {patPct > 0 && (
                                        <div className="flex flex-1 flex-col items-center justify-end h-full">
                                          <div className="w-full rounded-t bg-primary" style={{ height: `${patPct}%` }} />
                                        </div>
                                      )}
                                    </div>
                                    <p className="mt-2 text-xs font-bold">{r.period}</p>
                                    <p className="num text-xs text-muted-foreground">Rev: {r.revenueCr.toLocaleString('en-IN')}</p>
                                    {r.netIncomeCr != null && (
                                      <p className={cn('num text-xs font-semibold', r.netIncomeCr >= 0 ? 'text-up' : 'text-down')}>
                                        PAT: {r.netIncomeCr.toLocaleString('en-IN')}
                                      </p>
                                    )}
                                  </div>
                                )
                              })}
                            </div>

                            <div className="overflow-x-auto">
                              <table className="w-full min-w-[440px] text-xs">
                                <thead>
                                  <tr className="border-b border-border text-muted-foreground">
                                    <th className="py-2 text-left font-medium">Period</th>
                                    <th className="py-2 text-right font-medium">Revenue (Cr)</th>
                                    <th className="py-2 text-right font-medium">Net profit (Cr)</th>
                                    <th className="py-2 text-right font-medium">Net margin</th>
                                  </tr>
                                </thead>
                                <tbody className="num">
                                  {rows.map(r => (
                                    <tr key={r.period} className="row-hover border-b border-border/60 last:border-0">
                                      <td className="py-2 text-left font-semibold">{r.period}</td>
                                      <td className="py-2 text-right">{r.revenueCr.toLocaleString('en-IN')}</td>
                                      <td className={cn('py-2 text-right font-semibold', r.netIncomeCr != null && r.netIncomeCr < 0 ? 'text-down' : '')}>
                                        {r.netIncomeCr != null ? r.netIncomeCr.toLocaleString('en-IN') : '—'}
                                      </td>
                                      <td className="py-2 text-right">{r.marginPct != null ? `${r.marginPct.toFixed(1)}%` : '—'}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )
                      })()}
                    </CardContent>
                  </Card>
                </TabsContent>
              )}

              {/* ---- INDEX CONSTITUENTS ---- */}
              {isIndex && detail.constituents.length > 0 && (
                <TabsContent value="constituents" className="mt-3">
                  <Card className="gap-0 py-0">
                    <CardContent className="p-4 sm:p-5">
                      <h3 className="mb-3 text-sm font-bold">Key Index Constituents</h3>
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[480px] text-xs">
                          <thead>
                            <tr className="border-b border-border text-muted-foreground">
                              <th className="py-2 text-left font-medium">Stock</th>
                              <th className="py-2 text-right font-medium">LTP</th>
                              <th className="py-2 text-right font-medium">Change</th>
                              <th className="py-2 text-right font-medium">M-cap</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail.constituents.map(c => (
                              <tr
                                key={c.symbol}
                                onClick={() => navigate(`/stock/${encodeURIComponent(c.symbol)}?tf=${timeframe}`)}
                                className="row-hover group cursor-pointer border-b border-border/60 last:border-0"
                              >
                                <td className="py-2.5 pr-2">
                                  <div className="flex items-center gap-2.5">
                                    <CompanyLogo symbol={c.symbol} name={c.name} size={26} />
                                    <div className="min-w-0">
                                      <p className="font-semibold group-hover:text-foreground">{prettySymbol(c.symbol)}</p>
                                      <p className="truncate text-xs text-muted-foreground">{c.name}</p>
                                    </div>
                                  </div>
                                </td>
                                <td className="num py-2.5 text-right font-semibold">₹{formatINR(c.ltp)}</td>
                                <td className="py-2.5 text-right"><Pill change={null} changePct={c.changePct} /></td>
                                <td className="num py-2.5 text-right text-muted-foreground">{compactBig(c.mcapCr * 1e7)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </CardContent>
                  </Card>
                </TabsContent>
              )}

              {/* ---- REAL TECHNICALS ---- */}
              {detail.technicals && (
                <TabsContent value="technicals" className="mt-3">
                  <Card className="gap-0 py-0">
                    <CardContent className="space-y-4 p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold">Technical Summary (1D Series)</h3>
                          <p className="text-xs text-muted-foreground">Computed directly from 1-year daily OHLCV candles</p>
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className={cn(
                            'rounded-lg px-2.5 py-1 font-semibold',
                            detail.technicals.trend === 'Bullish'
                              ? 'bg-up/12 text-up'
                              : detail.technicals.trend === 'Bearish'
                                ? 'bg-down/12 text-down'
                                : 'bg-muted text-foreground'
                          )}>
                            Trend: {detail.technicals.trend}
                          </span>
                          <span className="rounded-lg border border-border bg-muted/50 px-2.5 py-1 font-semibold">
                            {detail.technicals.signal}
                          </span>
                        </div>
                      </div>

                      {detail.technicals.rsi != null && (
                        <RsiMeter rsi={detail.technicals.rsi} />
                      )}

                      <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                        {detail.technicals.sma20 != null && (
                          <SmaStat label="SMA 20" value={formatVal(detail.technicals.sma20)} above={ltpNum != null && ltpNum >= detail.technicals.sma20} />
                        )}
                        {detail.technicals.sma50 != null && (
                          <SmaStat label="SMA 50" value={formatVal(detail.technicals.sma50)} above={ltpNum != null && ltpNum >= detail.technicals.sma50} />
                        )}
                        {detail.technicals.sma200 != null && (
                          <SmaStat label="SMA 200" value={formatVal(detail.technicals.sma200)} above={ltpNum != null && ltpNum >= detail.technicals.sma200} />
                        )}
                        {detail.technicals.macd != null && (
                          <Stat label="MACD (12,26)" value={String(detail.technicals.macd)} />
                        )}
                        {detail.technicals.macdSignal != null && (
                          <Stat label="MACD Signal (9)" value={String(detail.technicals.macdSignal)} />
                        )}
                        {detail.technicals.avgVolume != null && (
                          <Stat label="20D Avg Volume" value={formatQty(detail.technicals.avgVolume)} />
                        )}
                        {detail.technicals.vwap20 != null && (
                          <Stat label="20D VWAP" value={formatVal(detail.technicals.vwap20)} />
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </TabsContent>
              )}

              {/* ---- LIVE PEERS ---- */}
              {!isIndex && detail.peers.length > 0 && (
                <TabsContent value="peers" className="mt-3">
                  <Card className="gap-0 py-0">
                    <CardContent className="p-4 sm:p-5">
                      <h3 className="mb-3 text-sm font-bold">Sector Peers ({meta?.sector})</h3>
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[480px] text-xs">
                          <thead>
                            <tr className="border-b border-border text-muted-foreground">
                              <th className="py-2 text-left font-medium">Company</th>
                              <th className="py-2 text-right font-medium">LTP</th>
                              <th className="py-2 text-right font-medium">Change</th>
                              <th className="py-2 text-right font-medium">P/E</th>
                              <th className="py-2 text-right font-medium">M-cap</th>
                            </tr>
                          </thead>
                          <tbody className="num">
                            {detail.peers.map(p => (
                              <tr key={p.symbol} className="row-hover group cursor-pointer border-b border-border/60 last:border-0" onClick={() => navigate(`/stock/${encodeURIComponent(p.symbol)}?tf=${timeframe}`)}>
                                <td className="py-2.5 text-left font-sans">
                                  <div className="flex items-center gap-2.5">
                                    <CompanyLogo symbol={p.symbol} name={p.name} size={26} />
                                    <div className="min-w-0">
                                      <p className="font-semibold">{prettySymbol(p.symbol)}</p>
                                      <p className="truncate text-xs text-muted-foreground">{p.name}</p>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-2.5 text-right font-semibold">{formatSymbolMoney(p.symbol, p.ltp)}</td>
                                <td className="py-2.5 text-right"><Pill change={null} changePct={p.changePct} /></td>
                                <td className="py-2.5 text-right">{p.pe.toFixed(1)}</td>
                                <td className="py-2.5 text-right text-muted-foreground">
                                  <span className="inline-flex items-center gap-1">
                                    {compactBig(p.mcapCr * 1e7, !isINR)}
                                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50 group-hover:text-foreground" />
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </CardContent>
                  </Card>
                </TabsContent>
              )}

              {/* ---- NEWS ---- */}
              <TabsContent value="news" className="mt-3">
                <Card className="gap-0 py-0">
                  <CardContent className="p-4 sm:p-5">
                    <h3 className="mb-3 text-sm font-bold">Latest News</h3>
                    {detail.news.length === 0 ? (
                      <p className="py-4 text-xs text-muted-foreground">No recent news articles matched {displayName}.</p>
                    ) : (
                      <div className="divide-y divide-border">
                        {detail.news.map(n => (
                          <div key={n.id} className="py-3 first:pt-0 last:pb-0">
                            <p className="text-sm font-semibold leading-snug">{n.headline}</p>
                            <p className="mt-1 text-xs text-muted-foreground">{n.source} · {timeAgo(n.publishedAt)}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          )}
        </div>

        {/* ============ Right: Order Ticket & Session Snapshot ============ */}
        <div ref={orderPanelRef} className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          {!isIndex && <OrderPanel symbol={symbol} requestedSide={requestedSide} />}

          {sessionStats.length > 0 && (
            <Card className="gap-0 py-0">
              <CardContent className="p-4">
                <h3 className="mb-3 text-xs font-semibold text-muted-foreground">
                  {isIndex ? 'Session Snapshot' : 'Trading Snapshot'}
                </h3>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  {sessionStats.map(item => (
                    <Stat key={item.label} label={item.label} value={item.value} />
                  ))}
                </div>
                {!isIndex && isINR && (
                  <button
                    onClick={() => navigate(`/option-chain?symbol=${encodeURIComponent(symbol)}`)}
                    className="mt-4 flex w-full items-center justify-between rounded-xl border border-border bg-muted/50 px-3 py-2 text-xs font-semibold transition-colors hover:bg-muted"
                  >
                    <span className="inline-flex items-center gap-2"><Layers className="h-3.5 w-3.5 text-muted-foreground" /> Option chain</span>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {detailLoading && !q && <SkeletonBox className="h-40 rounded-2xl" />}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="num mt-0.5 font-semibold">{value}</p>
    </div>
  )
}

function SmaStat({ label, value, above }: { label: string; value: string; above: boolean }) {
  return (
    <div className="rounded-xl border border-border/80 bg-muted/25 p-3">
      <div className="flex items-center justify-between gap-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className={cn('text-xs font-semibold', above ? 'text-up' : 'text-down')}>
          {above ? '▲ Above' : '▼ Below'}
        </span>
      </div>
      <p className="num mt-1 text-sm font-bold">{value}</p>
    </div>
  )
}

function RangeSliderBar({
  label,
  low,
  high,
  current,
  formatVal,
}: {
  label: string
  low: number
  high: number
  current: number
  formatVal: (v: number) => string
}) {
  const span = high - low
  const pct = span > 0 ? Math.max(0, Math.min(100, ((current - low) / span) * 100)) : 50
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <div className="num flex items-center gap-3 font-medium">
          <span>L: <b className="font-semibold text-foreground">{formatVal(low)}</b></span>
          <span>H: <b className="font-semibold text-foreground">{formatVal(high)}</b></span>
        </div>
      </div>
      <div className="relative h-2 w-full rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary/35" style={{ width: `${pct}%` }} />
        <span
          className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary shadow"
          style={{ left: `${pct}%` }}
        />
      </div>
    </div>
  )
}

function RsiMeter({ rsi }: { rsi: number }) {
  const clamped = Math.max(0, Math.min(100, rsi))
  const label = rsi >= 70 ? 'Overbought' : rsi <= 30 ? 'Oversold' : 'Neutral'
  return (
    <div className="rounded-xl border border-border/80 bg-muted/25 p-3">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-semibold">RSI (14)</span>
        <span className="num font-bold">
          {rsi.toFixed(1)} <span className="ml-1 font-medium text-muted-foreground">· {label}</span>
        </span>
      </div>
      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-gradient-to-r from-emerald-500/40 via-slate-300/60 to-rose-500/40 dark:via-slate-700/60">
        <span
          className="absolute top-1/2 h-3.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground"
          style={{ left: `${clamped}%` }}
        />
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
        <span>0 Oversold (30)</span>
        <span>50</span>
        <span>Overbought (70) 100</span>
      </div>
    </div>
  )
}

function AnalystConsensusCard({
  trend,
  target,
  current,
  formatVal,
}: {
  trend: NonNullable<StockDetail['analystTrend']>
  target: number | null
  current: number | null
  formatVal: (v: number) => string
}) {
  const buy = trend.strongBuy + trend.buy
  const hold = trend.hold
  const sell = trend.sell + trend.strongSell
  const total = buy + hold + sell
  if (total === 0) return null

  const buyPct = (buy / total) * 100
  const holdPct = (hold / total) * 100
  const sellPct = (sell / total) * 100
  const upside = target != null && current != null && current > 0 ? ((target - current) / current) * 100 : null

  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-4 sm:p-5">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-bold">Analyst Consensus</h3>
          <span className="text-xs text-muted-foreground">{total} analysts</span>
        </div>
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
          {buyPct > 0 && <div className="bg-primary" style={{ width: `${buyPct}%` }} />}
          {holdPct > 0 && <div className="bg-amber-400" style={{ width: `${holdPct}%` }} />}
          {sellPct > 0 && <div className="bg-rose-500" style={{ width: `${sellPct}%` }} />}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
          <div>
            <p className="text-muted-foreground">Buy</p>
            <p className="num font-bold text-up">{buyPct.toFixed(0)}% ({buy})</p>
          </div>
          <div>
            <p className="text-muted-foreground">Hold</p>
            <p className="num font-bold">{holdPct.toFixed(0)}% ({hold})</p>
          </div>
          <div>
            <p className="text-muted-foreground">Sell</p>
            <p className="num font-bold text-down">{sellPct.toFixed(0)}% ({sell})</p>
          </div>
        </div>
        {target != null && (
          <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-xs">
            <span className="text-muted-foreground">Mean target price</span>
            <span className="num font-bold">
              {formatVal(target)}
              {upside != null && (
                <span className={cn('ml-1.5 font-semibold', upside >= 0 ? 'text-up' : 'text-down')}>
                  ({upside >= 0 ? '+' : ''}{upside.toFixed(1)}%)
                </span>
              )}
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function ShareholdingCard({ sh }: { sh: NonNullable<StockDetail['shareholding']> }) {
  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-4 sm:p-5">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-bold">Shareholding Breakdown</h3>
          {sh.institutionsCount != null && (
            <span className="text-xs text-muted-foreground">{sh.institutionsCount} institutions</span>
          )}
        </div>
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
          {sh.promotersPct > 0 && <div className="bg-primary" style={{ width: `${sh.promotersPct}%` }} />}
          {sh.institutionsPct > 0 && <div className="bg-sky-500" style={{ width: `${sh.institutionsPct}%` }} />}
          {sh.publicPct > 0 && <div className="bg-slate-400 dark:bg-slate-600" style={{ width: `${sh.publicPct}%` }} />}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
          <div>
            <p className="flex items-center gap-1.5 text-muted-foreground">
              <span className="h-2 w-2 rounded-full bg-primary" /> Promoters
            </p>
            <p className="num mt-0.5 font-bold">{sh.promotersPct.toFixed(1)}%</p>
          </div>
          <div>
            <p className="flex items-center gap-1.5 text-muted-foreground">
              <span className="h-2 w-2 rounded-full bg-sky-500" /> Institutions
            </p>
            <p className="num mt-0.5 font-bold">{sh.institutionsPct.toFixed(1)}%</p>
          </div>
          <div>
            <p className="flex items-center gap-1.5 text-muted-foreground">
              <span className="h-2 w-2 rounded-full bg-slate-400" /> Public
            </p>
            <p className="num mt-0.5 font-bold">{sh.publicPct.toFixed(1)}%</p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
