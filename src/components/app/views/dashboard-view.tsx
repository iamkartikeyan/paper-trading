'use client'

import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { subscribeSymbols } from '@/lib/socket'
import { MarketStrip } from '../market-strip'
import { CompanyLogo } from '../company-logo'
import { AnimatedNumber, PnlText, PriceCell, ChangePill, StatusChip, Sparkline, SkeletonBox, EmptyState } from '../atoms'
import { formatMoney, prettySymbol, timeAgo, formatSymbolMoney } from '@/lib/format'
import { goStock, navigate } from '@/lib/hash-router'
import { num, fmt } from '@/lib/num'
import { Button } from '@/components/ui/button'
import { useEffect } from 'react'
import { TrendingUp, TrendingDown, Newspaper, ArrowRight, Wallet, ArrowUpRight, Flame } from 'lucide-react'

const stagger = {
  hidden: { opacity: 0, y: 12 },
  show: (i: number) => ({ opacity: 1, y: 0, transition: { delay: i * 0.04, duration: 0.3, ease: 'easeOut' as const } }),
}

export function DashboardView() {
  const liveTotals = useLiveStore(s => s.portfolioTotals)
  const gainersLosers = useLiveStore(s => s.gainersLosers)
  const connection = useLiveStore(s => s.connection)

  const { data: portfolio, isLoading: pLoading } = useQuery({
    queryKey: ['portfolio'],
    queryFn: () => api<any>('/api/portfolio'),
    refetchInterval: 30000,
  })

  const { data: holdings } = useQuery({
    queryKey: ['holdings'],
    queryFn: () => api<any>('/api/portfolio/holdings'),
    refetchInterval: 60000,
  })

  const { data: snapshots } = useQuery({
    queryKey: ['snapshots', 30],
    queryFn: () => api<any>('/api/portfolio/snapshots?days=30'),
    refetchInterval: 60000,
  })

  const { data: orders } = useQuery({
    queryKey: ['orders-recent'],
    queryFn: () => api<any>('/api/orders?pageSize=6'),
    refetchInterval: 30000,
  })

  const { data: watchlists } = useQuery({
    queryKey: ['watchlists'],
    queryFn: () => api<any>('/api/watchlists'),
  })

  const { data: news } = useQuery({
    queryKey: ['news'],
    queryFn: () => api<any>('/api/market/news?limit=6'),
    refetchInterval: 5 * 60 * 1000,
  })

  const { data: glRest } = useQuery({
    queryKey: ['gainers-losers'],
    queryFn: () => api<any>('/api/market/gainers-losers'),
    refetchInterval: 60000,
    enabled: connection !== 'CONNECTED',
  })

  // subscribe to holdings + watchlist symbols for live ticks
  useEffect(() => {
    const symbols = [...(holdings?.holdings ?? []).map((h: any) => h.symbol), ...(watchlists?.watchlists?.[0]?.items ?? []).map((i: any) => i.symbol)]
    if (symbols.length > 0) subscribeSymbols(Array.from(new Set(symbols)).slice(0, 60))
  }, [holdings, watchlists])

  const totals = liveTotals ?? portfolio?.valuation ?? null
  const gl = gainersLosers ?? glRest ?? null
  const snapshotRows = snapshots?.snapshots ?? []
  const sparkData = snapshotRows.map((s: any) => Number(s.totalValue))
  const minVal = sparkData.length ? Math.min(...sparkData) : Number(totals?.totalValue ?? 1000000)
  const maxVal = sparkData.length ? Math.max(...sparkData) : Number(totals?.totalValue ?? 1000000)
  const topMover = gl?.gainers?.[0]

  const cashVal = Number(totals?.cash ?? portfolio?.portfolio?.cash ?? 0)
  const investedVal = Number(totals?.invested ?? 0)

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Clean header row */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-xl font-bold text-foreground sm:text-2xl">
            Market & Portfolio Overview
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {portfolio?.market?.open ? 'NSE session open' : 'NSE closed — showing last close'} · {portfolio?.market?.istDate ?? ''}
          </p>
        </div>
        <Button onClick={() => navigate('/markets')} variant="outline" size="sm" className="border-border bg-card text-xs">
          Explore markets <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
        </Button>
      </div>

      <MarketStrip />

      {/* Portfolio summary + Gainers/Losers */}
      <motion.section variants={stagger} custom={1} initial="hidden" animate="show" className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="glass flex flex-col justify-between rounded-2xl p-5 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Portfolio value</p>
              {pLoading && !totals ? (
                <SkeletonBox className="mt-2 h-9 w-48" />
              ) : (
                <div className="mt-1 font-[family-name:var(--font-display)] text-3xl font-bold sm:text-4xl">
                  <AnimatedNumber value={Number(totals?.totalValue ?? 0)} format="inr" />
                </div>
              )}
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <PnlText value={Number(totals?.totalPnl ?? 0)} />
                <span className="text-muted-foreground">·</span>
                <PnlText value={Number(totals?.totalPnl ?? 0) / 10000} format="pct" className="text-xs" />
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs font-medium text-muted-foreground">Day P&amp;L</p>
              <div className="mt-1 text-xl font-semibold">
                <PnlText value={Number(totals?.dayPnl ?? 0)} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Cash <span className="num font-medium text-foreground">{formatMoney(cashVal, { decimals: 0 })}</span>
                {' · '}
                Invested <span className="num font-medium text-foreground">{formatMoney(investedVal, { decimals: 0 })}</span>
              </p>
            </div>
          </div>

          <div className="mt-4 border-t border-border pt-3">
            <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>Equity curve (30D)</span>
              <span className="num">
                {Math.abs(maxVal - minVal) < 1
                  ? `Flat at ${formatMoney(minVal, { decimals: 0 })}`
                  : `${formatMoney(minVal, { decimals: 0 })} – ${formatMoney(maxVal, { decimals: 0 })}`}
              </span>
            </div>
            <div className="flex items-stretch gap-3">
              <div className="flex flex-col justify-between py-1 text-[11px] font-medium text-muted-foreground">
                <span className="num">{formatMoney(maxVal, { decimals: 0 })}</span>
                <span className="num">{formatMoney(minVal, { decimals: 0 })}</span>
              </div>
              <div className="min-w-0 flex-1">
                <Sparkline data={sparkData} width={600} height={110} />
              </div>
            </div>
            <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>{snapshotRows[0]?.ts ? new Date(snapshotRows[0].ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Start'}</span>
              <span>Snapshots every 5 min during market hours</span>
              <span>Now</span>
            </div>
          </div>
        </div>

        <div className="grid grid-rows-2 gap-4">
          {/* Gainers */}
          <div className="glass rounded-2xl p-4">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-up">
              <TrendingUp className="h-3.5 w-3.5" /> Top gainers
            </div>
            {!gl ? (
              <div className="space-y-2">{[1, 2, 3].map(i => <SkeletonBox key={i} className="h-7 w-full" />)}</div>
            ) : (
              <div className="space-y-1">
                {gl.gainers.slice(0, 3).map((g: any) => (
                  <button key={g.symbol} onClick={() => goStock(g.symbol)} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition hover:bg-muted/70">
                    <span className="flex min-w-0 items-center gap-2 font-semibold">
                      <CompanyLogo symbol={g.symbol} size={22} rounded="rounded-md" />
                      <span className="truncate">{prettySymbol(g.symbol)}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="num text-muted-foreground">{formatSymbolMoney(g.symbol, g.ltp)}</span>
                      <span className="num font-semibold text-up">+{fmt(g.changePct)}%</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {/* Losers */}
          <div className="glass rounded-2xl p-4">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-down">
              <TrendingDown className="h-3.5 w-3.5" /> Top losers
            </div>
            {!gl ? (
              <div className="space-y-2">{[1, 2, 3].map(i => <SkeletonBox key={i} className="h-7 w-full" />)}</div>
            ) : (
              <div className="space-y-1">
                {gl.losers.slice(0, 3).map((g: any) => (
                  <button key={g.symbol} onClick={() => goStock(g.symbol)} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition hover:bg-muted/70">
                    <span className="flex min-w-0 items-center gap-2 font-semibold">
                      <CompanyLogo symbol={g.symbol} size={22} rounded="rounded-md" />
                      <span className="truncate">{prettySymbol(g.symbol)}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="num text-muted-foreground">{formatSymbolMoney(g.symbol, g.ltp)}</span>
                      <span className="num font-semibold text-down">{fmt(g.changePct)}%</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </motion.section>

      {/* Middle row: holdings + watchlist + orders */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Holdings snapshot */}
        <motion.section variants={stagger} custom={2} initial="hidden" animate="show" className="glass rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold"><Wallet className="h-4 w-4 text-primary" /> Holdings</h2>
            <button onClick={() => navigate('/portfolio')} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              View all <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          {(holdings?.holdings ?? []).length === 0 ? (
            <EmptyState
              icon="box"
              title="No holdings yet"
              body="Buy your first stock with virtual cash — search any NSE symbol with ⌘K."
              action={<Button size="sm" className="gradient-primary text-primary-foreground" onClick={() => goStock('RELIANCE.NS')}>Explore RELIANCE</Button>}
            />
          ) : (
            <div className="space-y-1.5">
              {(holdings?.holdings ?? []).slice(0, 5).map((h: any) => (
                <button key={h.symbol} onClick={() => goStock(h.symbol)} className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-muted/70">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <CompanyLogo symbol={h.symbol} size={30} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{prettySymbol(h.symbol)}</p>
                      <p className="text-xs text-muted-foreground">{h.quantity} qty · avg ₹{fmt(h.avgPrice)}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <PriceCell value={h.ltp} format={h.symbol.endsWith('.NS') || h.symbol.endsWith('.BO') ? 'inr' : 'usd'} className="text-sm font-semibold" />
                    <PnlText value={h.pnl} className="block text-xs" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </motion.section>

        {/* Watchlist preview */}
        <motion.section variants={stagger} custom={3} initial="hidden" animate="show" className="glass rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold"><TrendingUp className="h-4 w-4 text-primary" /> Watchlist</h2>
            <button onClick={() => navigate('/watchlists')} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              Manage <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <div className="space-y-1.5">
            {(watchlists?.watchlists?.[0]?.items ?? []).slice(0, 5).map((i: any) => (
              <button key={i.symbol} onClick={() => goStock(i.symbol)} className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-muted/70">
                <div className="flex min-w-0 items-center gap-2.5">
                  <CompanyLogo symbol={i.symbol} size={30} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{prettySymbol(i.symbol)}</p>
                    <p className="truncate text-xs text-muted-foreground">{i.name}</p>
                  </div>
                </div>
                <div className="text-right">
                  {i.ltp == null ? (
                    <span className="inline-block h-4 w-14 shimmer rounded" />
                  ) : (
                    <>
                      <PriceCell value={i.ltp} format={i.symbol.endsWith('.NS') || i.symbol.endsWith('.BO') ? 'inr' : 'usd'} className="text-sm font-semibold" />
                      <ChangePill change={i.change} changePct={i.changePct} className="block" currency={i.symbol.endsWith('.NS') || i.symbol.endsWith('.BO') ? 'INR' : 'USD'} />
                    </>
                  )}
                </div>
              </button>
            ))}
            {(watchlists?.watchlists?.[0]?.items ?? []).length === 0 && (
              <p className="py-6 text-center text-xs text-muted-foreground">Your watchlist is empty — add symbols from the Watchlists page.</p>
            )}
          </div>
        </motion.section>

        {/* Recent orders */}
        <motion.section variants={stagger} custom={4} initial="hidden" animate="show" className="glass rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold"><ArrowUpRight className="h-4 w-4 text-primary" /> Recent orders</h2>
            <button onClick={() => navigate('/orders')} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              All orders <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          {(orders?.orders ?? []).length === 0 ? (
            <EmptyState icon="chart" title="No orders yet" body="Your first paper trade is one search away. Zero real risk." />
          ) : (
            <div className="space-y-1.5">
              {(orders?.orders ?? []).slice(0, 5).map((o: any) => (
                <button key={o.id} onClick={() => navigate('/orders')} className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-muted/70">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <CompanyLogo symbol={o.symbol} size={30} />
                    <div className="min-w-0">
                      <p className="truncate text-sm">
                        <span className={o.side === 'BUY' ? 'font-semibold text-up' : 'font-semibold text-down'}>{o.side}</span>{' '}
                        <span className="font-semibold">{prettySymbol(o.symbol)}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {o.quantity} qty · {o.type} · {timeAgo(o.createdAt)}
                      </p>
                    </div>
                  </div>
                  <StatusChip status={o.status} />
                </button>
              ))}
            </div>
          )}
        </motion.section>
      </div>

      {/* News — clean borderless editorial rows (no nested cards) */}
      <motion.section variants={stagger} custom={5} initial="hidden" animate="show" className="glass rounded-2xl p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Newspaper className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">Market news</h2>
          </div>
          <button onClick={() => navigate('/news')} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            All stories <ArrowRight className="h-3 w-3" />
          </button>
        </div>
        <div className="grid grid-cols-1 gap-x-6 divide-y divide-border sm:grid-cols-2 sm:divide-y-0">
          {(news?.news ?? []).map((n: any) => (
            <a key={n.id} href={n.url} target="_blank" rel="noreferrer" className="group block rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/60">
              <p className="line-clamp-2 text-sm font-medium leading-snug text-foreground group-hover:text-primary">{n.headline}</p>
              <p className="mt-1 text-xs text-muted-foreground">{n.source} · {timeAgo(n.publishedAt)}</p>
            </a>
          ))}
          {(news?.news ?? []).length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">Loading market headlines…</p>}
        </div>
      </motion.section>

      {/* Top mover banner — matches palette cleanly */}
      {topMover && (
        <motion.div variants={stagger} custom={6} initial="hidden" animate="show" className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-up/12 text-up">
              <Flame className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold">Top mover right now: {prettySymbol(topMover.symbol)}</p>
              <p className="text-xs text-muted-foreground">
                Up <span className="num font-semibold text-up">+{fmt(topMover.changePct)}%</span> at{' '}
                <span className="num font-medium text-foreground">{formatSymbolMoney(topMover.symbol, num(topMover.ltp))}</span>
              </p>
            </div>
          </div>
          <Button size="sm" variant="outline" className="border-border bg-card text-xs font-semibold hover:border-primary/40" onClick={() => goStock(topMover.symbol)}>
            Open {prettySymbol(topMover.symbol)} <ArrowRight className="ml-1 h-3.5 w-3.5" />
          </Button>
        </motion.div>
      )}
    </div>
  )
}
