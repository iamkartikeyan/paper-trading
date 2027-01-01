'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  createChart,
  AreaSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type IPriceLine,
  type UTCTimestamp,
  type Time,
} from 'lightweight-charts'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { navigate } from '@/lib/hash-router'
import { useLiveStore } from '@/stores/live-store'
import { subscribeSymbols } from '@/lib/socket'
import { getMarketStatus } from '@shared/market-hours'
import { formatINR } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { SkeletonBox } from './atoms'
import { WatchlistStarButton } from './watchlist-star-button'
import { cn } from '@/lib/utils'
import { ArrowUpRight, CandlestickChart, Clock, RefreshCw } from 'lucide-react'

export const INDEX_RANGES = ['1d', '1w', '1m', '3m', '1y'] as const
export type IndexRange = (typeof INDEX_RANGES)[number]

const RANGE_META: Record<IndexRange, { label: string; periodText: string; intraday: boolean; periodMs: number }> = {
  '1d': { label: '1D', periodText: 'Today', intraday: true, periodMs: 60_000 },
  '1w': { label: '1W', periodText: 'Past 1W', intraday: true, periodMs: 300_000 },
  '1m': { label: '1M', periodText: 'Past 1M', intraday: true, periodMs: 900_000 },
  '3m': { label: '3M', periodText: 'Past 3M', intraday: false, periodMs: 3_600_000 },
  '1y': { label: '1Y', periodText: 'Past 1Y', intraday: false, periodMs: 86_400_000 },
}

interface Candle {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface IndexChartQuote {
  symbol: string
  name: string
  shortName: string
  ltp: number
  change: number
  changePct: number
  prevClose?: number
}

function formatAxisTick(time: Time, range: IndexRange): string {
  const ms = typeof time === 'number' ? time * 1000 : Date.now()
  const d = new Date(ms)
  if (range === '1d') {
    return d.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  }
  if (range === '1w' || range === '1m' || range === '3m') {
    return d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
    })
  }
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    year: '2-digit',
  })
}

function formatTooltipTime(ms: number, range: IndexRange): string {
  const d = new Date(ms)
  if (range === '1d' || range === '1w' || range === '1m') {
    return (
      d.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }) + ' IST'
    )
  }
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export function IndexAreaChart({ index }: { index: IndexChartQuote }) {
  const [range, setRange] = useState<IndexRange>('1d')
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const areaRef = useRef<ISeriesApi<'Area'> | null>(null)
  const prevCloseLineRef = useRef<IPriceLine | null>(null)
  const candlesRef = useRef<Candle[]>([])
  const candleMapRef = useRef<Map<number, Candle>>(new Map())

  const [hoveredState, setHoveredState] = useState<{
    key: string
    candle: Candle
    x: number
    y: number
    width: number
  } | null>(null)

  const liveTick = useLiveStore(s => s.quotes[index.symbol] ?? null)
  const storeMarketOpen = useLiveStore(s => s.marketOpen)
  const marketOpen = useMemo(() => storeMarketOpen || getMarketStatus().isOpen, [storeMarketOpen])

  // Fetch matching stock-detail quote so prevClose & live LTP match 1:1
  const { data: quoteRes } = useQuery<{ quote?: { ltp: number; change: number; changePct: number; prevClose: number; ts?: number } }>({
    queryKey: ['quote', index.symbol],
    queryFn: () => api(`/api/market/quote/${encodeURIComponent(index.symbol)}`),
    staleTime: 20_000,
    refetchInterval: marketOpen ? 30_000 : false,
    retry: 1,
  })

  useEffect(() => {
    subscribeSymbols([index.symbol])
  }, [index.symbol])

  const meta = RANGE_META[range]
  const { data, isLoading, isFetching, isError, refetch } = useQuery<{ candles: Candle[]; lastUpdated?: number | null }>({
    queryKey: ['candles', index.symbol, range],
    queryFn: () => api(`/api/market/candles/${encodeURIComponent(index.symbol)}?range=${range}`),
    staleTime: meta.intraday ? 60_000 : 5 * 60_000,
    gcTime: 10 * 60_000,
    retry: 1,
    refetchInterval: marketOpen && meta.intraday ? 60_000 : false,
  })

  const candles = useMemo(() => data?.candles ?? [], [data])
  const activeKey = `${index.symbol}:${range}`
  const activeKeyRef = useRef(activeKey)
  useEffect(() => {
    activeKeyRef.current = activeKey
  }, [activeKey])

  const hovered = hoveredState?.key === activeKey ? hoveredState : null

  // Resolve exact same quote values as Stock Detail page
  const q = liveTick ?? quoteRes?.quote
  const currentLtp = q?.ltp ?? index.ltp
  const prevClose = q?.prevClose ?? index.prevClose ?? 0

  // Compute period baseline & direction cleanly
  const periodBaseline = useMemo(() => {
    if (range === '1d') {
      if (prevClose > 0) return prevClose
      return candles[0]?.open ?? candles[0]?.close ?? currentLtp
    }
    return candles[0]?.close ?? currentLtp
  }, [range, prevClose, candles, currentLtp])

  const latestVal = useMemo(() => {
    if (range === '1d') return currentLtp
    return candles.length > 0 ? candles[candles.length - 1].close : currentLtp
  }, [range, candles, currentLtp])

  const periodDelta = range === '1d' ? (q?.change ?? index.change) : latestVal - periodBaseline
  const periodPct = range === '1d'
    ? (q?.changePct ?? index.changePct)
    : periodBaseline > 0
      ? ((latestVal - periodBaseline) / periodBaseline) * 100
      : 0

  const isUp = periodPct >= 0

  // Create lightweight-charts area chart instance once per mount
  useEffect(() => {
    if (!containerRef.current) return

    const readTheme = () => {
      const dark = document.documentElement.classList.contains('dark')
      return {
        text: dark ? '#b4bac4' : '#475569',
        grid: dark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.06)',
        border: dark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)',
        crosshair: dark ? 'rgba(148,163,184,0.45)' : 'rgba(71,85,105,0.45)',
        crossLabel: dark ? '#1e222d' : '#e2e8f0',
      }
    }

    const applyTheme = (c: IChartApi) => {
      const t = readTheme()
      c.applyOptions({
        layout: { textColor: t.text, fontFamily: 'var(--font-sans)', attributionLogo: false },
        grid: { vertLines: { color: t.grid }, horzLines: { color: t.grid } },
        crosshair: {
          mode: CrosshairMode.Magnet,
          vertLine: { color: t.crosshair, width: 1, style: LineStyle.Dashed, labelBackgroundColor: t.crossLabel },
          horzLine: { color: t.crosshair, width: 1, style: LineStyle.Dashed, labelBackgroundColor: t.crossLabel },
        },
        rightPriceScale: {
          borderColor: t.border,
          scaleMargins: { top: 0.1, bottom: 0.1 },
        },
        timeScale: {
          borderColor: t.border,
          rightOffset: 4,
          fixLeftEdge: true,
          fixRightEdge: true,
        },
      })
    }

    const chart = createChart(containerRef.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' } },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: { time: true, price: false } },
    })
    applyTheme(chart)

    const themeObs = new MutationObserver(() => applyTheme(chart))
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })

    const area = chart.addSeries(AreaSeries, {
      lineColor: '#00B386',
      topColor: 'rgba(0, 208, 156, 0.24)',
      bottomColor: 'rgba(0, 208, 156, 0.0)',
      lineWidth: 2,
      priceLineVisible: true,
      lastValueVisible: true,
      priceFormat: {
        type: 'custom',
        formatter: (price: number) => (Number.isFinite(price) ? formatINR(price) : ''),
      },
    })

    const onCrosshair = (param: { time?: Time; point?: { x: number; y: number } }) => {
      if (!param.time || typeof param.time !== 'number' || !param.point || !containerRef.current) {
        setHoveredState(null)
        return
      }
      const match = candleMapRef.current.get(param.time * 1000) ?? null
      if (!match) {
        setHoveredState(null)
        return
      }
      setHoveredState({
        key: activeKeyRef.current,
        candle: match,
        x: param.point.x,
        y: param.point.y,
        width: containerRef.current.clientWidth,
      })
    }

    chart.subscribeCrosshairMove(onCrosshair)
    chartRef.current = chart
    areaRef.current = area

    return () => {
      chart.unsubscribeCrosshairMove(onCrosshair)
      themeObs.disconnect()
      chart.remove()
      chartRef.current = null
      areaRef.current = null
      prevCloseLineRef.current = null
    }
  }, [])

  // Update time axis labels cleanly whenever range changes
  useEffect(() => {
    chartRef.current?.applyOptions({
      timeScale: {
        timeVisible: range === '1d',
        secondsVisible: false,
        rightOffset: 4,
        fixLeftEdge: true,
        fixRightEdge: true,
        tickMarkFormatter: (time: Time) => formatAxisTick(time, range),
      },
    })
  }, [range])

  // Clear chart immediately during fetch so mismatched stale candles never linger
  useEffect(() => {
    if (isLoading || isFetching) {
      areaRef.current?.setData([])
      if (prevCloseLineRef.current && areaRef.current) {
        try { areaRef.current.removePriceLine(prevCloseLineRef.current) } catch { /* disposed */ }
        prevCloseLineRef.current = null
      }
    }
  }, [index.symbol, range, isLoading, isFetching])

  // Bind fetched candles + colors + 1D previous close dotted baseline
  useEffect(() => {
    const chart = chartRef.current
    const area = areaRef.current
    if (!chart || !area) return
    if (isLoading || isFetching) return

    candlesRef.current = candles
    const map = new Map<number, Candle>()
    for (const c of candles) map.set(c.time, c)
    candleMapRef.current = map

    if (candles.length === 0 || isError) {
      area.setData([])
      return
    }

    area.applyOptions({
      lineColor: isUp ? '#00B386' : '#ef4444',
      topColor: isUp ? 'rgba(0, 208, 156, 0.24)' : 'rgba(239, 68, 68, 0.22)',
      bottomColor: isUp ? 'rgba(0, 208, 156, 0.0)' : 'rgba(239, 68, 68, 0.0)',
    })

    area.setData(
      candles.map(c => ({
        time: (c.time / 1000) as UTCTimestamp,
        value: c.close,
      }))
    )

    if (prevCloseLineRef.current) {
      try { area.removePriceLine(prevCloseLineRef.current) } catch { /* disposed */ }
      prevCloseLineRef.current = null
    }

    if (range === '1d' && prevClose > 0) {
      prevCloseLineRef.current = area.createPriceLine({
        price: prevClose,
        color: '#64748b',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'Prev close',
      })
    }

    chart.timeScale().fitContent()
  }, [candles, isUp, range, prevClose, isError, isLoading, isFetching])

  // Update last intraday point live only when market is open
  useEffect(() => {
    if (!marketOpen || !liveTick || !meta.intraday || !areaRef.current) return
    const last = candlesRef.current[candlesRef.current.length - 1]
    if (!last) return
    const currentStart = Math.floor(Date.now() / meta.periodMs) * meta.periodMs
    if (Math.floor(last.time / meta.periodMs) * meta.periodMs === currentStart) {
      areaRef.current.update({
        time: (last.time / 1000) as UTCTimestamp,
        value: liveTick.ltp,
      })
    }
  }, [liveTick, marketOpen, meta.intraday, meta.periodMs])

  const hoverStats = useMemo(() => {
    if (!hovered) return null
    const val = hovered.candle.close
    const base = periodBaseline > 0 ? periodBaseline : val
    const pct = base > 0 ? ((val - base) / base) * 100 : 0
    return {
      timeLabel: formatTooltipTime(hovered.candle.time, range),
      valueLabel: formatINR(val),
      pct,
    }
  }, [hovered, periodBaseline, range])

  const lastSessionLabel = useMemo(() => {
    const ts = data?.lastUpdated ?? (candles.length > 0 ? candles[candles.length - 1].time : null)
    if (!ts) return null
    return new Date(ts).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }) + ' IST'
  }, [data?.lastUpdated, candles])

  const showEmpty = !isLoading && !isFetching && (isError || candles.length === 0)
  const flat = Math.abs(periodPct) < 0.005

  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-4 sm:p-5">
        {/* Top header bar: Index name + value + change + Open details link + Timeframes */}
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <div className="flex items-center gap-2">
              <h2 className="font-[family-name:var(--font-display)] text-lg font-bold tracking-tight">
                {index.shortName}
              </h2>
              {!marketOpen && (
                <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/70 px-2 py-0.5 text-[11px] font-semibold text-foreground">
                  <Clock className="h-3 w-3 text-muted-foreground" /> Market closed
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="num text-xl font-extrabold tracking-tight">{formatINR(latestVal)}</span>
              <span className={cn('num text-xs font-semibold', flat ? 'text-muted-foreground' : isUp ? 'text-up' : 'text-down')}>
                {flat
                  ? '0.00%'
                  : `${isUp ? '▲ +' : '▼ -'}${formatINR(Math.abs(periodDelta))} (${isUp ? '+' : '-'}${Math.abs(periodPct).toFixed(2)}%)`}
                <span className="ml-1.5 font-medium text-muted-foreground">· {meta.periodText}</span>
              </span>
            </div>
            {!marketOpen && lastSessionLabel && (
              <span className="text-xs text-muted-foreground">Last session: {lastSessionLabel}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
            <WatchlistStarButton symbol={index.symbol} label={index.shortName} showLabel />
            <div className="inline-flex rounded-lg bg-muted/70 p-1" role="tablist" aria-label="Index chart timeframe">
              {INDEX_RANGES.map(tf => (
                <button
                  key={tf}
                  role="tab"
                  aria-selected={range === tf}
                  onClick={() => setRange(tf)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
                    range === tf
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {RANGE_META[tf].label}
                </button>
              ))}
            </div>
            <button
              onClick={() => navigate(`/stock/${encodeURIComponent(index.symbol)}`)}
              title={`Open full candlestick chart, technicals & option chain for ${index.shortName}`}
              className="gradient-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-95"
            >
              <CandlestickChart className="h-3.5 w-3.5" />
              <span>Full Chart & Option Chain</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Chart area: 220px mobile, 320px desktop */}
        <div className="relative h-[220px] w-full sm:h-[320px]">
          <div ref={containerRef} className="h-full w-full" />

          {/* Hover Tooltip */}
          {hovered && hoverStats && (
            <div
              className="pointer-events-none absolute top-2 z-20 rounded-lg border border-border bg-card/95 px-3 py-2 text-xs shadow-md backdrop-blur"
              style={{
                left: Math.min(Math.max(8, hovered.x + 12), Math.max(8, hovered.width - 185)),
              }}
            >
              <p className="font-medium text-muted-foreground">{hoverStats.timeLabel}</p>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="num text-sm font-bold text-foreground">{hoverStats.valueLabel}</span>
                <span
                  className={cn(
                    'num text-xs font-semibold',
                    Math.abs(hoverStats.pct) < 0.005
                      ? 'text-muted-foreground'
                      : hoverStats.pct > 0
                        ? 'text-up'
                        : 'text-down'
                  )}
                >
                  {Math.abs(hoverStats.pct) < 0.005
                    ? '0.00%'
                    : `${hoverStats.pct > 0 ? '▲ +' : '▼ '}${hoverStats.pct.toFixed(2)}%`}
                </span>
              </div>
            </div>
          )}

          {/* Loading Skeleton */}
          {(isLoading || isFetching) && (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-card/70 backdrop-blur-[1px]">
              <SkeletonBox className="h-full w-full rounded-xl" />
            </div>
          )}

          {/* Empty / Error state with Retry */}
          {showEmpty && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-border bg-muted/20 p-4 text-center">
              <p className="text-sm font-semibold text-foreground">No data for this range</p>
              <p className="text-xs text-muted-foreground">
                Could not load {RANGE_META[range].label} history for {index.shortName}.
              </p>
              <Button size="sm" variant="outline" onClick={() => refetch()} className="gap-1.5">
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </Button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
