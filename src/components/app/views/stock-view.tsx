'use client'

/**
 * Stock detail — the research terminal: live header, candles, order panel,
 * fundamentals, financial statements, shareholding, peers, analysts,
 * corporate actions, technicals, market depth & news.
 */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { navigate } from '@/lib/hash-router'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { subscribeSymbols } from '@/lib/socket'
import { CandleChart, type Timeframe } from '../candle-chart'
import { OrderPanel } from '../order-panel'
import { PriceCell, ChangePill, SkeletonBox, ChangePill as Pill } from '../atoms'
import { formatINR, formatQty, formatSymbolMoney, prettySymbol, timeAgo } from '@/lib/format'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Card, CardContent } from '@/components/ui/card'
import { COMPANY_MAP } from '@shared/instruments-data'
import { CompanyLogo } from '../company-logo'
import { cn } from '@/lib/utils'
import {
  Building2, LineChart, Users2, GitCompareArrows, Newspaper, Gauge,
  BarChart3, ReceiptIndianRupee, Trophy, CalendarClock, Layers,
} from 'lucide-react'

function compactBig(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—'
  if (n >= 1e12) return `₹${(n / 1e12).toFixed(2)}T`
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)}Cr`
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)}L`
  return `₹${formatINR(n, { decimals: 0 })}`
}

interface StockDetail {
  symbol: string
  company: { name: string; sector: string; industry: string; mcapCr: number; mcapClass: string; promoterPct: number; fiiPct: number; diiPct: number; divYield: number; pe: number; pb: number; isNifty50: boolean } | null
  quote: { ltp: number; change: number; changePct: number; open: number; dayHigh: number; dayLow: number; prevClose: number; volume: number }
  week52: { high: number; low: number }
  returns: { d1: number; w1: number; m1: number; m6: number; y1: number; y5: number }
  fundamentals: Record<string, number> | null
  financials: {
    annual: Array<{ year: number; revenue: number; pat: number; opm: number; eps: number; roe: number }>
    quarters: Array<{ quarter: string; revenue: number; pat: number; growthYoy: number; margin: number }>
    balanceSheet: Array<{ year: number; equity: number; reserves: number; borrowings: number; assets: number; liabilities: number; cash: number }>
    cashFlow: Array<{ year: number; cfo: number; capex: number; cff: number; cfi: number; fcf: number }>
  } | null
  shareholding: Array<{ quarter: string; promoters: number; fii: number; dii: number; public_: number; pledge: number }>
  dividends: Array<{ date: string; amount: number; type: string }>
  corporateActions: Array<{ date: string; action: string; details: string }>
  analysts: { ratings: Array<{ firm: string; rating: string; target: number; upsidePct: number }>; consensus: string; avgTarget: number; highTarget: number; lowTarget: number } | null
  peers: Array<{ symbol: string; name: string; ltp: number; changePct: number; pe: number; mcapCr: number }>
  technicals: { sma20: number; sma50: number; sma200: number; rsi: number; macd: number; macdSignal: number; macdHist: number; avgVolume: number; vwap20: number; trend: string; signal: string } | null
  depth: { buy: Array<{ price: number; qty: number; orders: number }>; sell: Array<{ price: number; qty: number; orders: number }> }
  news: Array<{ id: string; headline: string; summary: string; source: string; publishedAt: number; sentiment: string }>
}

export function StockView({ symbol }: { symbol: string }) {
  const [timeframe, setTimeframe] = useState<Timeframe>('1D')
  const tick = useLiveStore(s => s.quotes[symbol] ?? null)
  const connection = useLiveStore(s => s.connection)

  const { data: quoteRes } = useQuery({
    queryKey: ['quote', symbol],
    queryFn: () => api<any>(`/api/market/quote/${encodeURIComponent(symbol)}`),
    refetchInterval: connection === 'CONNECTED' ? 30000 : 8000,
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
  const isINR = symbol.endsWith('.NS') || symbol.endsWith('.BO') || symbol.startsWith('^')
  const isIndex = symbol.startsWith('^')
  const isEtf = symbol.includes('BEES') || symbol.includes('ETF')
  const meta = detail?.company

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      {/* ============ Live header ============ */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              {isIndex ? (
                <span className="gradient-primary flex h-10 w-10 items-center justify-center rounded-xl text-sm font-extrabold text-white">{prettySymbol(symbol).slice(1, 3)}</span>
              ) : (
                <CompanyLogo symbol={symbol} name={q?.name ?? meta?.name ?? detail?.company?.name} size={40} rounded="rounded-xl" />
              )}
              <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold sm:text-3xl">{prettySymbol(symbol)}</h1>
              <span className="rounded-md border border-border bg-muted/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{isINR ? 'NSE' : 'NASDAQ'}</span>
              {meta?.isNifty50 && <span className="rounded-md bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-accent">NIFTY 50</span>}
              {meta && <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">{meta.mcapClass} CAP</span>}
            </div>
            <p className="mt-0.5 truncate text-sm text-muted-foreground">{q?.name ?? meta?.name ?? detail?.company?.name ?? symbol}</p>
            <div className="mt-3 flex flex-wrap items-baseline gap-3">
              {!q ? (
                <SkeletonBox className="h-10 w-40" />
              ) : (
                <>
                  <div className="font-[family-name:var(--font-display)] text-3xl font-bold sm:text-4xl">
                    <PriceCell value={q.ltp} format={isINR ? 'inr' : 'usd'} />
                  </div>
                  <div className="pb-1">
                    <ChangePill change={q.change} changePct={q.changePct} currency={isINR ? 'INR' : 'USD'} />
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      Real-time feed · {new Date(q.ts ?? Date.now()).toLocaleTimeString('en-IN', { hour12: false })} IST
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-8 gap-y-2.5 text-xs sm:grid-cols-3">
            {q && (
              <>
                <Stat label="Day range" value={`${formatSymbolMoney(symbol, q.dayLow)} – ${formatSymbolMoney(symbol, q.dayHigh)}`} />
                <Stat label="Volume" value={formatQty(q.volume)} />
                <Stat label="Prev close" value={formatSymbolMoney(symbol, q.prevClose)} />
                <Stat label="Open" value={formatSymbolMoney(symbol, q.open)} />
                <Stat label="Bid / Ask" value={q.bid && q.ask ? `${Number(q.bid).toFixed(2)} / ${Number(q.ask).toFixed(2)}` : '—'} />
                <Stat label="52W range" value={detail ? `${fmt(detail.week52.low)} – ${fmt(detail.week52.high)}` : '—'} />
              </>
            )}
          </div>
        </div>
        {/* returns strip */}
        {detail && !isIndex && (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
            {([['1D', detail.returns.d1], ['1W', detail.returns.w1], ['1M', detail.returns.m1], ['6M', detail.returns.m6], ['1Y', detail.returns.y1], ['5Y', detail.returns.y5]] as const).map(([label, val]) => (
              <span key={label} className="rounded-lg bg-muted/70 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                {label} <span className={cn('num font-bold', val >= 0 ? 'text-up' : 'text-down')}>{val >= 0 ? '+' : ''}{Number(val ?? 0).toFixed(2)}%</span>
              </span>
            ))}
          </div>
        )}
      </motion.div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_340px]">
        {/* ============ Left: chart + research tabs ============ */}
        <div className="min-w-0 space-y-4">
          <CandleChart symbol={symbol} timeframe={timeframe} onTimeframeChange={setTimeframe} marketOpen />

          {/* research tabs */}
          {detail && !isIndex && (
            <Tabs defaultValue="overview">
              <TabsList className="nice-scroll h-auto w-max max-w-full gap-1 overflow-x-auto bg-muted/60 p-1">
                {[
                  ['overview', 'Overview', BarChart3],
                  ['company', 'Company', Building2],
                  ['financials', 'Financials', ReceiptIndianRupee],
                  ['shareholding', 'Shareholding', Users2],
                  ['peers', 'Peers', GitCompareArrows],
                  ['analysts', 'Analysts', Trophy],
                  ['actions', 'Actions & Dividends', CalendarClock],
                  ['technicals', 'Technicals', Gauge],
                  ['news', 'News', Newspaper],
                ].map(([v, label, Icon]) => (
                  <TabsTrigger key={v as string} value={v as string} className="gap-1.5 rounded-lg px-3 py-1.5 text-xs data-[state=active]:bg-card">
                    {/* @ts-expect-error icon */}
                    <Icon className="h-3.5 w-3.5" /> {label as string}
                  </TabsTrigger>
                ))}
              </TabsList>

              {/* ---- Overview ---- */}
              <TabsContent value="overview" className="mt-3">
                <Card><CardContent className="p-5">
                  <h3 className="mb-3 text-sm font-bold">Key Statistics</h3>
                  <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-4">
                    <Stat label="Market cap" value={meta ? `₹${formatINR(meta.mcapCr * 1e7, { decimals: 0 })}` : '—'} />
                    <Stat label="P/E (TTM)" value={detail.fundamentals?.pe != null ? Number(detail.fundamentals.pe).toFixed(2) : '—'} />
                    <Stat label="P/B" value={detail.fundamentals?.pb != null ? Number(detail.fundamentals.pb).toFixed(2) : '—'} />
                    <Stat label="EPS" value={detail.fundamentals ? `₹${Number(detail.fundamentals.eps ?? 0).toFixed(2)}` : '—'} />
                    <Stat label="ROE" value={detail.fundamentals ? `${Number(detail.fundamentals.roe ?? 0).toFixed(1)}%` : '—'} />
                    <Stat label="ROCE" value={detail.fundamentals ? `${Number(detail.fundamentals.roce ?? 0).toFixed(1)}%` : '—'} />
                    <Stat label="Dividend yield" value={detail.fundamentals ? `${Number(detail.fundamentals.dividendYield ?? 0).toFixed(2)}%` : '—'} />
                    <Stat label="Debt / Equity" value={detail.fundamentals?.debtToEquity != null ? Number(detail.fundamentals.debtToEquity).toFixed(2) : '—'} />
                    <Stat label="Book value" value={detail.fundamentals ? `₹${Number(detail.fundamentals.bookValue ?? 0).toFixed(1)}` : '—'} />
                    <Stat label="Face value" value={detail.fundamentals ? `₹${detail.fundamentals.faceValue}` : '—'} />
                    <Stat label="Beta" value={company?.beta != null ? Number(company.beta).toFixed(2) : '—'} />
                    <Stat label="Sector P/E" value={detail.fundamentals ? `${Number(detail.fundamentals.sectorPe ?? 0).toFixed(1)}` : '—'} />
                  </div>
                  {/* market depth */}
                  <h3 className="mb-3 mt-6 text-sm font-bold">Market Depth (5 levels)</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[480px] text-xs">
                      <thead>
                        <tr className="text-muted-foreground">
                          <th className="py-1.5 text-left font-medium">Orders</th>
                          <th className="py-1.5 text-right font-medium">Qty</th>
                          <th className="py-1.5 text-right font-medium">Buy price</th>
                          <th className="py-1.5 text-right font-medium">Sell price</th>
                          <th className="py-1.5 text-right font-medium">Qty</th>
                          <th className="py-1.5 text-right font-medium">Orders</th>
                        </tr>
                      </thead>
                      <tbody className="num">
                        {detail.depth.buy.map((b, i) => {
                          const s = detail.depth.sell[i]
                          return (
                            <tr key={i} className="border-t border-border/60">
                              <td className="py-1.5 text-left text-muted-foreground">{b.orders}</td>
                              <td className="py-1.5 text-right text-muted-foreground">{b.qty.toLocaleString('en-IN')}</td>
                              <td className="py-1.5 text-right font-bold text-up">{b.price.toFixed(2)}</td>
                              <td className="py-1.5 text-right font-bold text-down">{s?.price.toFixed(2)}</td>
                              <td className="py-1.5 text-right text-muted-foreground">{s?.qty.toLocaleString('en-IN')}</td>
                              <td className="py-1.5 text-right text-muted-foreground">{s?.orders}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </CardContent></Card>
              </TabsContent>

              {/* ---- Company ---- */}
              <TabsContent value="company" className="mt-3">
                <Card><CardContent className="p-5">
                  <h3 className="text-base font-bold">{meta?.name}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {meta?.name} is a leading {meta?.industry?.toLowerCase()} company in India, operating in the {meta?.sector} sector.
                    {meta?.isNifty50 ? ' It is a constituent of the NIFTY 50 index.' : ' It trades on the National Stock Exchange (NSE).'}
                    {meta ? ` With a market capitalisation of ₹${formatINR(meta.mcapCr * 1e7, { decimals: 0 })}, it is classified as a ${meta.mcapClass.toLowerCase()}-cap stock.` : ''}
                    {' '}Promoters hold {meta?.promoterPct?.toFixed(1) ?? '—'}%, foreign institutional investors hold {meta?.fiiPct?.toFixed(1) ?? '—'}% and domestic institutions hold {meta?.diiPct?.toFixed(1) ?? '—'}% of the shares.
                  </p>
                  <div className="mt-5 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                    <Stat label="Sector" value={meta?.sector ?? '—'} />
                    <Stat label="Industry" value={meta?.industry ?? '—'} />
                    <Stat label="Exchange" value="NSE · BSE" />
                    <Stat label="Currency" value="INR (₹)" />
                  </div>
                </CardContent></Card>
              </TabsContent>

              {/* ---- Financials ---- */}
              <TabsContent value="financials" className="mt-3">
                {detail.financials && (
                  <div className="space-y-4">
                    <Card><CardContent className="p-5">
                      <h3 className="mb-4 text-sm font-bold">Annual Results (₹ crore)</h3>
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[560px] text-xs">
                          <thead><tr className="border-b border-border text-muted-foreground">
                            <th className="py-2 text-left font-medium">Year</th>
                            <th className="py-2 text-right font-medium">Revenue</th>
                            <th className="py-2 text-right font-medium">Net profit</th>
                            <th className="py-2 text-right font-medium">OPM</th>
                            <th className="py-2 text-right font-medium">EPS</th>
                            <th className="py-2 text-right font-medium">ROE</th>
                          </tr></thead>
                          <tbody className="num">
                            {detail.financials.annual.map(a => (
                              <tr key={a.year} className="row-hover border-b border-border/60">
                                <td className="py-2 text-left font-semibold">{a.year}</td>
                                <td className="py-2 text-right">{a.revenue.toLocaleString('en-IN')}</td>
                                <td className="py-2 text-right">{a.pat.toLocaleString('en-IN')}</td>
                                <td className="py-2 text-right">{a.opm}%</td>
                                <td className="py-2 text-right">₹{a.eps.toFixed(2)}</td>
                                <td className="py-2 text-right">{a.roe}%</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </CardContent></Card>
                    <Card><CardContent className="p-5">
                      <h3 className="mb-4 text-sm font-bold">Quarterly Results (₹ crore)</h3>
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[500px] text-xs">
                          <thead><tr className="border-b border-border text-muted-foreground">
                            <th className="py-2 text-left font-medium">Quarter</th>
                            <th className="py-2 text-right font-medium">Revenue</th>
                            <th className="py-2 text-right font-medium">Net profit</th>
                            <th className="py-2 text-right font-medium">YoY growth</th>
                            <th className="py-2 text-right font-medium">Margin</th>
                          </tr></thead>
                          <tbody className="num">
                            {detail.financials.quarters.map(a => (
                              <tr key={a.quarter} className="row-hover border-b border-border/60">
                                <td className="py-2 text-left font-semibold">{a.quarter}</td>
                                <td className="py-2 text-right">{a.revenue.toLocaleString('en-IN')}</td>
                                <td className="py-2 text-right">{a.pat.toLocaleString('en-IN')}</td>
                                <td className={cn('py-2 text-right font-semibold', a.growthYoy >= 0 ? 'text-up' : 'text-down')}>{a.growthYoy >= 0 ? '+' : ''}{a.growthYoy}%</td>
                                <td className="py-2 text-right">{a.margin}%</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </CardContent></Card>
                    <div className="grid gap-4 md:grid-cols-2">
                      <Card><CardContent className="p-5">
                        <h3 className="mb-4 text-sm font-bold">Balance Sheet (₹ crore)</h3>
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[380px] text-xs">
                            <thead><tr className="border-b border-border text-muted-foreground">
                              <th className="py-2 text-left font-medium">Year</th>
                              <th className="py-2 text-right font-medium">Equity</th>
                              <th className="py-2 text-right font-medium">Borrowings</th>
                              <th className="py-2 text-right font-medium">Assets</th>
                            </tr></thead>
                            <tbody className="num">
                              {detail.financials.balanceSheet.map(b => (
                                <tr key={b.year} className="row-hover border-b border-border/60">
                                  <td className="py-2 text-left font-semibold">{b.year}</td>
                                  <td className="py-2 text-right">{b.equity.toLocaleString('en-IN')}</td>
                                  <td className="py-2 text-right">{b.borrowings.toLocaleString('en-IN')}</td>
                                  <td className="py-2 text-right">{b.assets.toLocaleString('en-IN')}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </CardContent></Card>
                      <Card><CardContent className="p-5">
                        <h3 className="mb-4 text-sm font-bold">Cash Flow (₹ crore)</h3>
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[380px] text-xs">
                            <thead><tr className="border-b border-border text-muted-foreground">
                              <th className="py-2 text-left font-medium">Year</th>
                              <th className="py-2 text-right font-medium">CFO</th>
                              <th className="py-2 text-right font-medium">Capex</th>
                              <th className="py-2 text-right font-medium">Free CF</th>
                            </tr></thead>
                            <tbody className="num">
                              {detail.financials.cashFlow.map(c => (
                                <tr key={c.year} className="row-hover border-b border-border/60">
                                  <td className="py-2 text-left font-semibold">{c.year}</td>
                                  <td className="py-2 text-right">{c.cfo.toLocaleString('en-IN')}</td>
                                  <td className="py-2 text-right">{c.capex.toLocaleString('en-IN')}</td>
                                  <td className={cn('py-2 text-right font-semibold', c.fcf >= 0 ? 'text-up' : 'text-down')}>{c.fcf.toLocaleString('en-IN')}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </CardContent></Card>
                    </div>
                  </div>
                )}
              </TabsContent>

              {/* ---- Shareholding ---- */}
              <TabsContent value="shareholding" className="mt-3">
                <Card><CardContent className="p-5">
                  <h3 className="mb-4 text-sm font-bold">Shareholding Pattern (%)</h3>
                  <div className="space-y-3">
                    {detail.shareholding.map(s => (
                      <div key={s.quarter} className="flex items-center gap-3">
                        <span className="w-20 shrink-0 text-xs font-medium">{s.quarter}</span>
                        <div className="flex h-6 flex-1 overflow-hidden rounded-md">
                          <div className="flex items-center justify-center bg-primary/70 text-[9px] font-bold text-white" style={{ width: `${s.promoters}%` }}>{s.promoters > 9 ? `P ${s.promoters}` : ''}</div>
                          <div className="flex items-center justify-center bg-sky-500/70 text-[9px] font-bold text-white" style={{ width: `${s.fii}%` }}>{s.fii > 9 ? `FII ${s.fii}` : ''}</div>
                          <div className="flex items-center justify-center bg-amber-500/70 text-[9px] font-bold text-white" style={{ width: `${s.dii}%` }}>{s.dii > 9 ? `DII ${s.dii}` : ''}</div>
                          <div className="flex items-center justify-center bg-muted text-[9px] font-semibold text-muted-foreground" style={{ width: `${s.public_}%` }}>{s.public_ > 12 ? `Public ${s.public_}` : ''}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-4 border-t border-border pt-4 text-xs">
                    <LegendSwatch cls="bg-primary/70" label={`Promoters ${detail.shareholding[0]?.promoters ?? 0}%`} />
                    <LegendSwatch cls="bg-sky-500/70" label={`FII ${detail.shareholding[0]?.fii ?? 0}%`} />
                    <LegendSwatch cls="bg-amber-500/70" label={`DII ${detail.shareholding[0]?.dii ?? 0}%`} />
                    <LegendSwatch cls="bg-muted" label={`Public ${detail.shareholding[0]?.public_ ?? 0}%`} />
                  </div>
                  {(detail.shareholding[0]?.pledge ?? 0) > 0 && (
                    <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-accent">⚠ {detail.shareholding[0].pledge}% of promoter holding is pledged.</p>
                  )}
                </CardContent></Card>
              </TabsContent>

              {/* ---- Peers ---- */}
              <TabsContent value="peers" className="mt-3">
                <Card><CardContent className="p-5">
                  <h3 className="mb-4 text-sm font-bold">Peer Comparison · {meta?.sector}</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[520px] text-xs">
                      <thead><tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 text-left font-medium">Company</th>
                        <th className="py-2 text-right font-medium">LTP</th>
                        <th className="py-2 text-right font-medium">Change</th>
                        <th className="py-2 text-right font-medium">P/E</th>
                        <th className="py-2 text-right font-medium">M-cap</th>
                      </tr></thead>
                      <tbody className="num">
                        <tr className="row-hover cursor-pointer border-b-2 border-primary/40 bg-primary/5" onClick={() => navigate(`/stock/${encodeURIComponent(symbol)}`)}>
                          <td className="py-2.5 text-left font-bold text-primary">{prettySymbol(symbol)} (this)</td>
                          <td className="py-2.5 text-right font-bold">{fmt(q?.ltp)}</td>
                          <td className="py-2.5 text-right"><Pill change={q?.change ?? null} changePct={q?.changePct ?? 0} /></td>
                          <td className="py-2.5 text-right">{detail.fundamentals?.pe?.toFixed(1)}</td>
                          <td className="py-2.5 text-right">{compactBig((meta?.mcapCr ?? 0) * 1e7)}</td>
                        </tr>
                        {detail.peers.map(p => (
                          <tr key={p.symbol} className="row-hover cursor-pointer border-b border-border/60" onClick={() => navigate(`/stock/${encodeURIComponent(p.symbol)}`)}>
                            <td className="py-2.5 text-left font-semibold">{prettySymbol(p.symbol)}</td>
                            <td className="py-2.5 text-right">{fmt(p.ltp)}</td>
                            <td className="py-2.5 text-right"><Pill change={null} changePct={p.changePct} /></td>
                            <td className="py-2.5 text-right">{p.pe.toFixed(1)}</td>
                            <td className="py-2.5 text-right">{compactBig(p.mcapCr * 1e7)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent></Card>
              </TabsContent>

              {/* ---- Analysts ---- */}
              <TabsContent value="analysts" className="mt-3">
                {detail.analysts && (
                  <div className="grid gap-4 md:grid-cols-[1fr_280px]">
                    <Card><CardContent className="p-5">
                      <h3 className="mb-4 text-sm font-bold">Analyst Recommendations</h3>
                      <div className="space-y-2">
                        {detail.analysts.ratings.map(r => (
                          <div key={r.firm} className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5 text-sm">
                            <span className="font-medium">{r.firm}</span>
                            <span className={cn('rounded-md px-2 py-0.5 text-[11px] font-bold',
                              r.rating === 'BUY' || r.rating === 'ACCUMULATE' ? 'bg-up/10 text-up' : r.rating === 'HOLD' ? 'bg-amber-500/10 text-amber-accent' : 'bg-down/10 text-down')}>
                              {r.rating}
                            </span>
                            <span className="num text-xs">TP ₹{r.target.toLocaleString('en-IN')}</span>
                            <span className={cn('num text-xs font-semibold', r.upsidePct >= 0 ? 'text-up' : 'text-down')}>{r.upsidePct >= 0 ? '+' : ''}{r.upsidePct}%</span>
                          </div>
                        ))}
                      </div>
                    </CardContent></Card>
                    <Card><CardContent className="space-y-4 p-5">
                      <div className="rounded-xl bg-primary/10 p-4 text-center">
                        <p className="text-xs font-semibold text-primary">CONSENSUS</p>
                        <p className="mt-1 font-[family-name:var(--font-display)] text-2xl font-extrabold text-primary">{detail.analysts.consensus}</p>
                      </div>
                      <Stat label="Average target" value={`₹${detail.analysts.avgTarget.toLocaleString('en-IN')}`} />
                      <Stat label="High target" value={`₹${detail.analysts.highTarget.toLocaleString('en-IN')}`} />
                      <Stat label="Low target" value={`₹${detail.analysts.lowTarget.toLocaleString('en-IN')}`} />
                      <Stat label="Upside to avg" value={`${(((detail.analysts.avgTarget - (q?.ltp ?? 0)) / (q?.ltp ?? 1)) * 100).toFixed(1)}%`} />
                    </CardContent></Card>
                  </div>
                )}
              </TabsContent>

              {/* ---- Actions & dividends ---- */}
              <TabsContent value="actions" className="mt-3">
                <div className="grid gap-4 md:grid-cols-2">
                  <Card><CardContent className="p-5">
                    <h3 className="mb-4 text-sm font-bold">Dividend History</h3>
                    {detail.dividends.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">No dividends declared in the last 5 years.</p>
                    ) : (
                      <table className="w-full text-xs">
                        <thead><tr className="border-b border-border text-muted-foreground">
                          <th className="py-2 text-left font-medium">Date</th>
                          <th className="py-2 text-left font-medium">Type</th>
                          <th className="py-2 text-right font-medium">Amount</th>
                        </tr></thead>
                        <tbody className="num">
                          {detail.dividends.map((d, i) => (
                            <tr key={i} className="row-hover border-b border-border/60">
                              <td className="py-2 text-left">{d.date}</td>
                              <td className="py-2 text-left text-muted-foreground">{d.type}</td>
                              <td className="py-2 text-right font-semibold">₹{d.amount.toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </CardContent></Card>
                  <Card><CardContent className="p-5">
                    <h3 className="mb-4 text-sm font-bold">Corporate Actions</h3>
                    <div className="space-y-2">
                      {detail.corporateActions.map((a, i) => (
                        <div key={i} className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
                          <div>
                            <p className="text-sm font-semibold">{a.action}</p>
                            <p className="text-xs text-muted-foreground">{a.details}</p>
                          </div>
                          <span className="num shrink-0 text-xs text-muted-foreground">{a.date}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent></Card>
                </div>
              </TabsContent>

              {/* ---- Technicals ---- */}
              <TabsContent value="technicals" className="mt-3">
                {detail.technicals && (
                  <Card><CardContent className="p-5">
                    <h3 className="mb-4 text-sm font-bold">Technical Indicators</h3>
                    <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-4">
                      <Stat label="Trend (20/50 SMA)" value={detail.technicals.trend} />
                      <Stat label="Signal" value={detail.technicals.signal} />
                      <Stat label="RSI (14)" value={`${detail.technicals.rsi} ${detail.technicals.rsi > 70 ? '(overbought)' : detail.technicals.rsi < 30 ? '(oversold)' : ''}`} />
                      <Stat label="MACD (12,26,9)" value={detail.technicals.macd.toFixed(2)} />
                      <Stat label="MACD signal" value={detail.technicals.macdSignal.toFixed(2)} />
                      <Stat label="MACD histogram" value={detail.technicals.macdHist.toFixed(2)} />
                      <Stat label="SMA 20" value={fmt(detail.technicals.sma20)} />
                      <Stat label="SMA 50" value={fmt(detail.technicals.sma50)} />
                      <Stat label="SMA 200" value={fmt(detail.technicals.sma200)} />
                      <Stat label="VWAP (20D)" value={fmt(detail.technicals.vwap20)} />
                      <Stat label="Avg volume (20D)" value={formatQty(detail.technicals.avgVolume)} />
                    </div>
                    <div className="mt-5 flex flex-wrap gap-2">
                      <span className={cn('rounded-lg px-3 py-1.5 text-xs font-bold', detail.technicals.trend === 'UPTREND' ? 'bg-up/10 text-up' : detail.technicals.trend === 'DOWNTREND' ? 'bg-down/10 text-down' : 'bg-muted text-muted-foreground')}>
                        {detail.technicals.trend}
                      </span>
                      <span className={cn('rounded-lg px-3 py-1.5 text-xs font-bold', detail.technicals.signal === 'BUY' ? 'bg-up/10 text-up' : detail.technicals.signal === 'SELL' ? 'bg-down/10 text-down' : 'bg-amber-500/10 text-amber-accent')}>
                        {detail.technicals.signal}
                      </span>
                    </div>
                  </CardContent></Card>
                )}
              </TabsContent>

              {/* ---- News ---- */}
              <TabsContent value="news" className="mt-3">
                <Card><CardContent className="p-5">
                  <h3 className="mb-4 text-sm font-bold">Latest News</h3>
                  <div className="space-y-3">
                    {detail.news.map(n => (
                      <div key={n.id} className="rounded-xl border border-border p-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <p className="text-sm font-semibold leading-snug">{n.headline}</p>
                          <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold', n.sentiment === 'POSITIVE' ? 'bg-up/10 text-up' : n.sentiment === 'NEGATIVE' ? 'bg-down/10 text-down' : 'bg-muted text-muted-foreground')}>
                            {n.sentiment}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{n.summary}</p>
                        <p className="mt-2 text-[11px] text-muted-foreground">{n.source} · {timeAgo(n.publishedAt)}</p>
                      </div>
                    ))}
                  </div>
                </CardContent></Card>
              </TabsContent>
            </Tabs>
          )}

          {/* index/ETF description */}
          {(isIndex || isEtf) && detail && (
            <Card><CardContent className="p-5">
              <h3 className="text-sm font-bold">About {q?.name ?? prettySymbol(symbol)}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {isIndex
                  ? `${q?.name} is a benchmark index tracked in real time by the TradeSim market engine, along with sectoral and global indices. Open the Option Chain to trade its derivatives in the simulator.`
                  : `This ETF tracks ${detail.company ? 'the underlying index' : 'its benchmark'} and can be traded in the simulator like any stock.`}
              </p>
            </CardContent></Card>
          )}
        </div>

        {/* ============ Right: order panel ============ */}
        <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          {!isIndex && <OrderPanel symbol={symbol} />}
          {isIndex && (
            <Card><CardContent className="p-5 text-center">
              <h3 className="font-bold">Trade {prettySymbol(symbol)} derivatives</h3>
              <p className="mt-2 text-xs text-muted-foreground">Index options & futures with live greeks, OI and max pain.</p>
              <button
                onClick={() => navigate(`/option-chain?symbol=${encodeURIComponent(symbol)}`)}
                className="gradient-primary mt-4 h-10 w-full rounded-xl text-sm font-bold text-white"
              >
                Open Option Chain
              </button>
            </CardContent></Card>
          )}
          {!isIndex && (
            <Card><CardContent className="p-4 text-center">
              <button
                onClick={() => navigate(`/option-chain?symbol=${encodeURIComponent(symbol)}`)}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-muted/60 py-2.5 text-sm font-semibold transition-colors hover:border-primary/40 hover:text-primary"
              >
                <Layers className="h-4 w-4" /> F&O · Option Chain
              </button>
            </CardContent></Card>
          )}
          <p className="px-1 text-center text-[10px] leading-relaxed text-muted-foreground">
            Orders execute against live LTP with staleness checks. LIMIT/SL orders are watched tick-by-tick by the matching engine — fills stream in real time.
          </p>
        </div>
      </div>

      {detailLoading && <SkeletonBox className="h-40 rounded-2xl" />}
    </div>
  )
}

function Stat({ label, value }: { label: string; value?: string | number | null }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="num mt-0.5 font-semibold">{value ?? '—'}</p>
    </div>
  )
}

function LegendSwatch({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 text-muted-foreground">
      <span className={cn('h-3 w-3 rounded', cls)} /> {label}
    </span>
  )
}

function fmt(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—'
  return `₹${formatINR(v)}`
}
