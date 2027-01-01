'use client'

/**
 * Shared price & volume chart component for equities, ETFs, and indices.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  createChart,
  CandlestickSeries,
  AreaSeries,
  HistogramSeries,
  LineSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
  type Time,
} from 'lightweight-charts'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { subscribeSymbols } from '@/lib/socket'
import { formatINR } from '@/lib/format'
import { WatchlistStarButton } from './watchlist-star-button'
import { cn } from '@/lib/utils'
import { CandlestickChart, LineChart } from 'lucide-react'

export const TIMEFRAMES = ['1d', '5d', '1m', '6m', 'ytd', '1y', '5y', 'max'] as const
export type Timeframe = (typeof TIMEFRAMES)[number]

const RANGE_DISPLAY: Record<Timeframe, { label: string; title: string; periodMs: number; intraday: boolean }> = {
  '1d': { label: '1D', title: '1 day (1m candles)', periodMs: 60_000, intraday: true },
  '5d': { label: '5D', title: '5 days (5m candles)', periodMs: 300_000, intraday: true },
  '1m': { label: '1M', title: '1 month (15m candles)', periodMs: 900_000, intraday: true },
  '6m': { label: '6M', title: '6 months (daily candles)', periodMs: 86_400_000, intraday: false },
  'ytd': { label: 'YTD', title: 'Year to date (daily candles)', periodMs: 86_400_000, intraday: false },
  '1y': { label: '1Y', title: '1 year (daily candles)', periodMs: 86_400_000, intraday: false },
  '5y': { label: '5Y', title: '5 years (weekly candles)', periodMs: 7 * 86_400_000, intraday: false },
  'max': { label: 'MAX', title: 'All available history (monthly candles)', periodMs: 30 * 86_400_000, intraday: false },
}

interface Candle {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

function sma(data: Candle[], period: number): Array<{ time: UTCTimestamp; value: number }> {
  const out: Array<{ time: UTCTimestamp; value: number }> = []
  let sum = 0
  for (let i = 0; i < data.length; i++) {
    sum += data[i].close
    if (i >= period) sum -= data[i - period].close
    if (i >= period - 1) out.push({ time: (data[i].time / 1000) as UTCTimestamp, value: sum / period })
  }
  return out
}

function formatPriceLabel(price: number, currency: 'INR' | 'USD'): string {
  if (!Number.isFinite(price)) return ''
  return currency === 'INR' ? `₹${formatINR(price)}` : `$${price.toFixed(2)}`
}

function formatVolCount(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return ''
  if (v >= 1e7) return `${(v / 1e7).toFixed(2)}Cr`
  if (v >= 1e5) return `${(v / 1e5).toFixed(2)}L`
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`
  return String(Math.round(v))
}

function formatAxisTick(time: Time, tf: Timeframe): string {
  const ms = typeof time === 'number' ? time * 1000 : Date.now()
  const d = new Date(ms)
  if (tf === '1d') {
    return d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false })
  }
  if (tf === '5d' || tf === '1m' || tf === '6m' || tf === 'ytd' || tf === '1y') {
    return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })
  }
  if (tf === '5y') {
    return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', month: 'short', year: '2-digit' })
  }
  return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', year: 'numeric' })
}

function formatCandleTime(ms: number, tf: Timeframe): string {
  const d = new Date(ms)
  if (tf === '1d' || tf === '5d' || tf === '1m') {
    return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
  }
  if (tf === '6m' || tf === 'ytd' || tf === '1y' || tf === '5y') {
    return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })
  }
  return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', month: 'short', year: 'numeric' })
}

export function CandleChart({
  symbol,
  label,
  timeframe,
  onTimeframeChange,
  marketOpen,
  currency = 'INR',
  livePrice,
  changePct,
}: {
  symbol: string
  label?: string
  timeframe: Timeframe
  onTimeframeChange: (tf: Timeframe) => void
  marketOpen: boolean
  currency?: 'INR' | 'USD'
  livePrice?: number | null
  changePct?: number | null
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const lineRef = useRef<ISeriesApi<'Area'> | null>(null)
  const volumeRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const sma20Ref = useRef<ISeriesApi<'Line'> | null>(null)
  const sma50Ref = useRef<ISeriesApi<'Line'> | null>(null)
  const priceLineRef = useRef<any>(null)
  const candlesRef = useRef<Candle[]>([])
  const candleMapRef = useRef<Map<number, Candle>>(new Map())

  const [chartMode, setChartMode] = useState<'candle' | 'line'>('candle')
  const [showSma20, setShowSma20] = useState(true)
  const [showSma50, setShowSma50] = useState(true)
  const [hoveredState, setHoveredState] = useState<{ key: string; candle: Candle } | null>(null)
  const activeKey = `${symbol}:${timeframe}`
  const activeKeyRef = useRef(activeKey)
  useEffect(() => {
    activeKeyRef.current = activeKey
  }, [activeKey])
  const hovered = hoveredState?.key === activeKey ? hoveredState.candle : null

  const tick = useLiveStore(s => s.quotes[symbol] ?? null)

  const isIntraday = RANGE_DISPLAY[timeframe].intraday
  const { data, refetch, isError, isLoading, isFetching } = useQuery<{ candles: Candle[]; coverage: string }>({
    queryKey: ['candles', symbol, timeframe],
    queryFn: () => api<{ candles: Candle[]; coverage: string }>(`/api/market/candles/${encodeURIComponent(symbol)}?range=${timeframe}`),
    staleTime: isIntraday ? 60_000 : 5 * 60_000,
    gcTime: 10 * 60_000,
    retry: 1,
    refetchInterval: marketOpen && isIntraday ? 60_000 : false,
  })

  useEffect(() => {
    subscribeSymbols([symbol])
  }, [symbol])

  const candles = useMemo(() => data?.candles ?? [], [data])
  const isIndex = symbol.startsWith('^')
  const hasVolume = useMemo(() => !isIndex && candles.some(c => c.volume > 0), [isIndex, candles])

  // Create chart instance once per mount
  useEffect(() => {
    if (!containerRef.current) return
    const themeColors = () => {
      const dark = document.documentElement.classList.contains('dark')
      return {
        text: dark ? '#b4bac4' : '#475569',
        grid: dark ? 'rgba(255,255,255,0.045)' : 'rgba(15,23,42,0.05)',
        border: dark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.09)',
        crosshair: 'rgba(99,102,241,0.55)',
        crossLabel: dark ? '#1e222d' : '#e2e8f0',
      }
    }
    const applyTheme = (chart: IChartApi) => {
      const c = themeColors()
      chart.applyOptions({
        layout: { textColor: c.text, fontFamily: 'var(--font-sans)', attributionLogo: false },
        grid: { vertLines: { color: c.grid }, horzLines: { color: c.grid } },
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: { color: c.crosshair, width: 1, style: LineStyle.Dashed, labelBackgroundColor: c.crossLabel },
          horzLine: { color: c.crosshair, width: 1, style: LineStyle.Dashed, labelBackgroundColor: c.crossLabel },
        },
        rightPriceScale: { borderColor: c.border, scaleMargins: { top: 0.08, bottom: 0.08 } },
        timeScale: { borderColor: c.border, rightOffset: 4, fixLeftEdge: true, fixRightEdge: true },
      })
    }

    const chart = createChart(containerRef.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' } },
    })
    applyTheme(chart)

    const themeObserver = new MutationObserver(() => applyTheme(chart))
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    chartRef.current = chart

    const priceFormat = {
      type: 'custom' as const,
      formatter: (price: number) => formatPriceLabel(price, currency),
    }

    candleRef.current = chart.addSeries(CandlestickSeries, {
      upColor: '#00B386',
      downColor: '#ef4444',
      borderUpColor: '#00B386',
      borderDownColor: '#ef4444',
      wickUpColor: '#00B386',
      wickDownColor: '#ef4444',
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat,
    })
    lineRef.current = chart.addSeries(AreaSeries, {
      lineColor: '#00B386',
      topColor: 'rgba(0, 208, 156, 0.22)',
      bottomColor: 'rgba(0, 208, 156, 0.0)',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      visible: false,
      priceFormat,
    })
    sma20Ref.current = chart.addSeries(LineSeries, {
      color: '#f59e0b',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat,
    })
    sma50Ref.current = chart.addSeries(LineSeries, {
      color: '#6366f1',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat,
    })

    const onCrosshair = (param: { time?: Time }) => {
      if (!param.time || typeof param.time !== 'number') {
        setHoveredState(null)
        return
      }
      const match = candleMapRef.current.get(param.time * 1000) ?? null
      setHoveredState(match ? { key: activeKeyRef.current, candle: match } : null)
    }
    chart.subscribeCrosshairMove(onCrosshair)

    return () => {
      chart.unsubscribeCrosshairMove(onCrosshair)
      themeObserver.disconnect()
      chart.remove()
      chartRef.current = null
      candleRef.current = null
      lineRef.current = null
      volumeRef.current = null
      sma20Ref.current = null
      sma50Ref.current = null
      priceLineRef.current = null
    }
  }, [currency])

  // Time axis labels matched to selected range: only 1D shows intraday clock times; 5D/1M+ show dates
  useEffect(() => {
    chartRef.current?.timeScale().applyOptions({
      timeVisible: timeframe === '1d',
      secondsVisible: false,
      rightOffset: 4,
      fixLeftEdge: true,
      fixRightEdge: true,
      tickMarkFormatter: (time: Time) => formatAxisTick(time, timeframe),
    })
  }, [timeframe])

  // Clear stale chart while fetching new symbol/timeframe so half-empty charts never show
  useEffect(() => {
    if (isLoading || isFetching) {
      candleRef.current?.setData([])
      lineRef.current?.setData([])
      volumeRef.current?.setData([])
      sma20Ref.current?.setData([])
      sma50Ref.current?.setData([])
    }
  }, [symbol, timeframe, isLoading, isFetching])

  // Bind fetched candles + separate volume pane (hidden when no volume)
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    if (isLoading || isFetching) return

    candlesRef.current = candles
    const map = new Map<number, Candle>()
    for (const c of candles) map.set(c.time, c)
    candleMapRef.current = map

    if (candles.length === 0 || isError) {
      candleRef.current?.setData([])
      lineRef.current?.setData([])
      sma20Ref.current?.setData([])
      sma50Ref.current?.setData([])
      if (volumeRef.current) {
        volumeRef.current.setData([])
        if (chart.panes().length > 1) chart.removePane(1)
        volumeRef.current = null
      }
      return
    }

    candleRef.current?.setData(
      candles.map(c => ({
        time: (c.time / 1000) as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    )
    lineRef.current?.setData(
      candles.map(c => ({
        time: (c.time / 1000) as UTCTimestamp,
        value: c.close,
      }))
    )

    if (hasVolume) {
      if (!volumeRef.current) {
        volumeRef.current = chart.addSeries(
          HistogramSeries,
          {
            priceFormat: { type: 'volume' },
            priceLineVisible: false,
            lastValueVisible: false,
          },
          1
        )
      }
      volumeRef.current.setData(
        candles.map(c => ({
          time: (c.time / 1000) as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.35)',
        }))
      )
      const panes = chart.panes()
      if (panes.length > 1) panes[1].setHeight(82)
    } else if (volumeRef.current) {
      volumeRef.current.setData([])
      if (chart.panes().length > 1) chart.removePane(1)
      volumeRef.current = null
    }

    sma20Ref.current?.setData(showSma20 ? sma(candles, 20) : [])
    sma50Ref.current?.setData(showSma50 ? sma(candles, 50) : [])
    chart.timeScale().fitContent()
  }, [candles, hasVolume, isError, isLoading, isFetching, showSma20, showSma50])

  // Switch between Candle and Line series cleanly
  useEffect(() => {
    candleRef.current?.applyOptions({ visible: chartMode === 'candle' })
    lineRef.current?.applyOptions({ visible: chartMode === 'line' })
  }, [chartMode])

  // Single dotted live price line matching header price exactly
  const resolvedPrice = livePrice ?? tick?.ltp ?? (candles.length > 0 ? candles[candles.length - 1].close : null)
  const resolvedPct = changePct ?? tick?.changePct ?? 0

  const priceLineOwnerRef = useRef<'candle' | 'line' | null>(null)

  useEffect(() => {
    const targetSeries = chartMode === 'candle' ? candleRef.current : lineRef.current
    if (!targetSeries || resolvedPrice == null) return

    const color = resolvedPct >= 0 ? '#00B386' : '#ef4444'
    if (priceLineRef.current && priceLineOwnerRef.current === chartMode) {
      // Mutate in-place on live ticks (0ms, zero canvas/DOM teardown)
      priceLineRef.current.applyOptions({ price: resolvedPrice, color })
    } else {
      if (priceLineRef.current) {
        try { candleRef.current?.removePriceLine(priceLineRef.current) } catch { /* disposed */ }
        try { lineRef.current?.removePriceLine(priceLineRef.current) } catch { /* disposed */ }
        priceLineRef.current = null
      }
      priceLineRef.current = targetSeries.createPriceLine({
        price: resolvedPrice,
        color,
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: '',
      })
      priceLineOwnerRef.current = chartMode
    }

    // Live intraday last-candle update ONLY when market is open
    if (marketOpen && tick && RANGE_DISPLAY[timeframe].intraday) {
      const last = candlesRef.current[candlesRef.current.length - 1]
      if (last) {
        const period = RANGE_DISPLAY[timeframe].periodMs
        const currentPeriodStart = Math.floor(Date.now() / period) * period
        if (Math.floor(last.time / period) * period === currentPeriodStart) {
          if (chartMode === 'candle') {
            candleRef.current?.update({
              time: (last.time / 1000) as UTCTimestamp,
              open: last.open,
              high: Math.max(last.high, tick.ltp),
              low: Math.min(last.low, tick.ltp),
              close: tick.ltp,
            })
          } else {
            lineRef.current?.update({
              time: (last.time / 1000) as UTCTimestamp,
              value: tick.ltp,
            })
          }
        }
      }
    }
  }, [resolvedPrice, resolvedPct, tick, marketOpen, timeframe, chartMode])

  const sma20Latest = useMemo(() => {
    if (!showSma20 || candles.length < 20) return null
    const arr = sma(candles, 20)
    return arr[arr.length - 1]?.value ?? null
  }, [showSma20, candles])

  const sma50Latest = useMemo(() => {
    if (!showSma50 || candles.length < 50) return null
    const arr = sma(candles, 50)
    return arr[arr.length - 1]?.value ?? null
  }, [showSma50, candles])

  const displayCandle = hovered ?? (candles.length > 0 ? candles[candles.length - 1] : null)
  const displayChange = displayCandle ? displayCandle.close - displayCandle.open : 0
  const displayPct = displayCandle && displayCandle.open ? (displayChange / displayCandle.open) * 100 : 0

  const showSkeleton = isLoading || isFetching
  const showEmpty = !showSkeleton && (isError || candles.length === 0)

  return (
    <div className="glass overflow-hidden rounded-2xl">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2.5">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Time range">
          {TIMEFRAMES.map(tf => (
            <button
              key={tf}
              role="tab"
              aria-selected={tf === timeframe}
              title={RANGE_DISPLAY[tf].title}
              onClick={() => onTimeframeChange(tf)}
              className={cn(
                'rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors',
                tf === timeframe ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
              )}
            >
              {RANGE_DISPLAY[tf].label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!marketOpen && (
            <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              Market closed
            </span>
          )}

          {/* Candle / Line toggle */}
          <div className="flex items-center rounded-lg border border-border bg-muted/50 p-0.5" role="group" aria-label="Chart type">
            <button
              type="button"
              onClick={() => setChartMode('candle')}
              className={cn(
                'flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
                chartMode === 'candle' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
              aria-pressed={chartMode === 'candle'}
            >
              <CandlestickChart className="h-3.5 w-3.5" /> Candle
            </button>
            <button
              type="button"
              onClick={() => setChartMode('line')}
              className={cn(
                'flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
                chartMode === 'line' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
              aria-pressed={chartMode === 'line'}
            >
              <LineChart className="h-3.5 w-3.5" /> Line
            </button>
          </div>

          {/* SMA 20 / 50 chips */}
          <button
            type="button"
            onClick={() => setShowSma20(v => !v)}
            className={cn(
              'flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors',
              showSma20
                ? 'border-amber-500/40 bg-amber-500/12 text-amber-800 dark:text-amber-300'
                : 'border-border bg-transparent text-muted-foreground hover:text-foreground'
            )}
            aria-pressed={showSma20}
          >
            <span className={cn('h-2 w-2 rounded-full', showSma20 ? 'bg-amber-500' : 'bg-muted-foreground/40')} />
            SMA 20
          </button>
          <button
            type="button"
            onClick={() => setShowSma50(v => !v)}
            className={cn(
              'flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors',
              showSma50
                ? 'border-indigo-500/40 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                : 'border-border bg-transparent text-muted-foreground hover:text-foreground'
            )}
            aria-pressed={showSma50}
          >
            <span className={cn('h-2 w-2 rounded-full', showSma50 ? 'bg-indigo-500' : 'bg-muted-foreground/40')} />
            SMA 50
          </button>
          <WatchlistStarButton symbol={symbol} label={label} />
        </div>
      </div>

      {/* Hover OHLCV tooltip & SMA values legend */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border/60 bg-muted/25 px-3 py-1.5 text-xs">
        {displayCandle ? (
          <div className="num flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium text-muted-foreground">{formatCandleTime(displayCandle.time, timeframe)}</span>
            <span className="text-muted-foreground">O <span className="font-semibold text-foreground">{formatPriceLabel(displayCandle.open, currency)}</span></span>
            <span className="text-muted-foreground">H <span className="font-semibold text-foreground">{formatPriceLabel(displayCandle.high, currency)}</span></span>
            <span className="text-muted-foreground">L <span className="font-semibold text-foreground">{formatPriceLabel(displayCandle.low, currency)}</span></span>
            <span className="text-muted-foreground">C <span className="font-semibold text-foreground">{formatPriceLabel(displayCandle.close, currency)}</span></span>
            {hasVolume && displayCandle.volume > 0 && (
              <span className="text-muted-foreground">Vol <span className="font-semibold text-foreground">{formatVolCount(displayCandle.volume)}</span></span>
            )}
            <span className={cn('font-semibold', displayChange >= 0 ? 'text-up' : 'text-down')}>
              {displayChange >= 0 ? '+' : '-'}{formatPriceLabel(Math.abs(displayChange), currency)} ({displayChange >= 0 ? '+' : ''}{displayPct.toFixed(2)}%)
            </span>
          </div>
        ) : (
          <span className="text-muted-foreground">{data?.coverage ?? 'Price chart'}</span>
        )}
        <div className="num flex items-center gap-3">
          {sma20Latest != null && (
            <span className="text-amber-800 dark:text-amber-300">
              SMA 20 <span className="font-semibold">{formatPriceLabel(sma20Latest, currency)}</span>
            </span>
          )}
          {sma50Latest != null && (
            <span className="text-indigo-700 dark:text-indigo-300">
              SMA 50 <span className="font-semibold">{formatPriceLabel(sma50Latest, currency)}</span>
            </span>
          )}
        </div>
      </div>

      {/* Chart viewport */}
      <div className="relative h-[400px] sm:h-[460px]">
        <div ref={containerRef} className={cn('h-full w-full', (showSkeleton || showEmpty) && 'opacity-0')} />
        {showSkeleton && (
          <div className="absolute inset-0 p-4">
            <div className="shimmer h-full w-full rounded-xl" />
          </div>
        )}
        {showEmpty && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
            <div>
              <p className="text-sm font-medium text-foreground">No data for this range</p>
              <p className="mt-1 text-xs text-muted-foreground">Price candles for {timeframe} could not be loaded.</p>
              <button
                type="button"
                onClick={() => { void refetch() }}
                className="mt-3 rounded-lg border border-border bg-card px-3.5 py-1.5 text-xs font-semibold hover:bg-muted/70"
              >
                Retry
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer coverage */}
      <div className="flex items-center justify-between border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
        <span>{data?.coverage ?? ''}</span>
        <span>{candles.length > 0 ? `${candles.length} candles · IST` : ''}</span>
      </div>
    </div>
  )
}
