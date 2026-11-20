'use client'

/**
 * Candlestick chart — TradingView Lightweight Charts v5.
 * Real OHLCV from the API (provider → Timescale/SQLite store). Never demo data.
 * Features: crosshair, volume histogram pane overlay, SMA(20)/SMA(50) overlays,
 * live LTP price line (pulses on tick), dark theme.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { subscribeSymbols } from '@/lib/socket'
import { cn } from '@/lib/utils'

export const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1H', '1D', '1W', '1M'] as const
export type Timeframe = (typeof TIMEFRAMES)[number]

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

const PERIOD_MS: Record<Timeframe, number> = {
  '1m': 60_000, '5m': 300_000, '15m': 900_000, '30m': 1_800_000,
  '1H': 3_600_000, '1D': 86_400_000, '1W': 7 * 86_400_000, '1M': 30 * 86_400_000,
}

export function CandleChart({ symbol, timeframe, onTimeframeChange, marketOpen }: { symbol: string; timeframe: Timeframe; onTimeframeChange: (tf: Timeframe) => void; marketOpen: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volumeRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const sma20Ref = useRef<ISeriesApi<'Line'> | null>(null)
  const sma50Ref = useRef<ISeriesApi<'Line'> | null>(null)
  const priceLineRef = useRef<any>(null)
  const candlesRef = useRef<Candle[]>([])
  const [showSma20, setShowSma20] = useState(true)
  const [showSma50, setShowSma50] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const tick = useLiveStore(s => s.quotes[symbol] ?? null)

  const { data, refetch, isError, isLoading: queryLoading } = useQuery<{ candles: Candle[]; coverage: string }>({
    queryKey: ['candles', symbol, timeframe],
    queryFn: async () => {
      const res = await api<{ candles: Candle[]; coverage: string }>(`/api/market/candles/${encodeURIComponent(symbol)}?timeframe=${timeframe}`)
      return res
    },
    staleTime: 60_000,
    retry: 1,
    refetchInterval: marketOpen ? 60_000 : false,
  })

  useEffect(() => {
    subscribeSymbols([symbol])
  }, [symbol])

  // create chart once (theme-aware: re-tints when the dark class flips)
  useEffect(() => {
    if (!containerRef.current) return
    const themeColors = () => {
      const dark = document.documentElement.classList.contains('dark')
      return {
        text: dark ? '#9ba1a8' : '#6b7280',
        grid: dark ? 'rgba(255,255,255,0.045)' : 'rgba(15,23,42,0.05)',
        border: dark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)',
        crosshair: 'rgba(16,185,129,0.5)',
        crossLabel: dark ? '#1e2126' : '#e8ebef',
      }
    }
    const applyTheme = (chart: IChartApi) => {
      const c = themeColors()
      chart.applyOptions({
        layout: { textColor: c.text, fontFamily: 'var(--font-inter), sans-serif', attributionLogo: false },
        grid: { vertLines: { color: c.grid }, horzLines: { color: c.grid } },
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: { color: c.crosshair, width: 1, style: LineStyle.Dashed, labelBackgroundColor: c.crossLabel },
          horzLine: { color: c.crosshair, width: 1, style: LineStyle.Dashed, labelBackgroundColor: c.crossLabel },
        },
        rightPriceScale: { borderColor: c.border },
        timeScale: { borderColor: c.border },
        localization: {
          priceFormatter: (price: number) => `₹${price >= 1000 ? price.toLocaleString('en-IN', { maximumFractionDigits: 0 }) : price.toFixed(2)}`,
        },
      })
    }
    const chart = createChart(containerRef.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' } },
      localization: {
        priceFormatter: (price: number) => `₹${price >= 1000 ? price.toLocaleString('en-IN', { maximumFractionDigits: 0 }) : price.toFixed(2)}`,
      },
    })
    applyTheme(chart)
    // re-tint on theme toggle
    const themeObserver = new MutationObserver(() => applyTheme(chart))
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    chartRef.current = chart

    candleRef.current = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981', downColor: '#ef4444',
      borderUpColor: '#10b981', borderDownColor: '#ef4444',
      wickUpColor: '#10b981', wickDownColor: '#ef4444',
      priceLineColor: '#10b981',
    })
    volumeRef.current = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'vol',
      color: 'rgba(148,163,184,0.4)',
    })
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.86, bottom: 0 } })
    sma20Ref.current = chart.addSeries(LineSeries, { color: '#f59e0b', lineWidth: 1, priceLineVisible: false, lastValueVisible: false })
    sma50Ref.current = chart.addSeries(LineSeries, { color: '#38bdf8', lineWidth: 1, priceLineVisible: false, lastValueVisible: false })

    return () => {
      themeObserver.disconnect()
      chart.remove()
      chartRef.current = null
      candleRef.current = null
      priceLineRef.current = null
    }
  }, [])

  // timeframe changes → update timeScale visibility
  useEffect(() => {
    chartRef.current?.timeScale().applyOptions({
      timeVisible: timeframe !== '1D' && timeframe !== '1W' && timeframe !== '1M',
    })
  }, [timeframe])

  // data changes → setData
  useEffect(() => {
    if (isError || !data?.candles || data.candles.length === 0) {
      const id = setTimeout(() => {
        setLoading(false)
        setError(isError ? 'Couldn\u2019t reach the data provider — check connection and retry' : 'No candle data available yet for this timeframe')
      }, 0)
      return () => clearTimeout(id)
    }
    const clr = setTimeout(() => setError(null), 0)
    const candles = data.candles
    candlesRef.current = candles
    const candleData = candles.map(c => ({
      time: (c.time / 1000) as UTCTimestamp,
      open: c.open, high: c.high, low: c.low, close: c.close,
    }))
    candleRef.current?.setData(candleData)
    volumeRef.current?.setData(
      candles.map(c => ({
        time: (c.time / 1000) as UTCTimestamp,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(16,185,129,0.28)' : 'rgba(239,68,68,0.28)',
      }))
    )
    sma20Ref.current?.setData(showSma20 ? sma(candles, 20) : [])
    sma50Ref.current?.setData(showSma50 ? sma(candles, 50) : [])
    chartRef.current?.timeScale().fitContent()
    const done = setTimeout(() => setLoading(false), 0)
    return () => {
      clearTimeout(clr)
      clearTimeout(done)
    }
  }, [data, isError])

  // SMA toggles
  useEffect(() => {
    sma20Ref.current?.setData(showSma20 && candlesRef.current.length > 0 ? sma(candlesRef.current, 20) : [])
    sma50Ref.current?.setData(showSma50 && candlesRef.current.length > 0 ? sma(candlesRef.current, 50) : [])
  }, [showSma20, showSma50])

  // live LTP: price line + intraday last-candle update
  useEffect(() => {
    if (!tick || !candleRef.current) return
    // price line
    if (priceLineRef.current) candleRef.current.removePriceLine(priceLineRef.current)
    priceLineRef.current = candleRef.current.createPriceLine({
      price: tick.ltp,
      color: tick.changePct >= 0 ? '#10b981' : '#ef4444',
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      axisLabelVisible: true,
      title: 'LTP',
    })
    // live candle update for intraday timeframes while market open
    if (marketOpen && PERIOD_MS[timeframe] < 86_400_000) {
      const candles = candlesRef.current
      const last = candles[candles.length - 1]
      if (last) {
        const period = PERIOD_MS[timeframe]
        const currentPeriodStart = Math.floor(Date.now() / period) * period
        if (Math.floor(last.time / period) * period === currentPeriodStart) {
          candleRef.current.update({
            time: (last.time / 1000) as UTCTimestamp,
            open: last.open,
            high: Math.max(last.high, tick.ltp),
            low: Math.min(last.low, tick.ltp),
            close: tick.ltp,
          })
        }
      }
    }
    return () => {
      if (priceLineRef.current && candleRef.current) {
        try {
          candleRef.current.removePriceLine(priceLineRef.current)
        } catch {
          /* chart may already be disposed */
        }
        priceLineRef.current = null
      }
    }
  }, [tick, marketOpen, timeframe])

  const coverage = useMemo(() => data?.coverage ?? '', [data])

  return (
    <div className="glass overflow-hidden rounded-2xl">
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2.5">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="timeframe">
          {TIMEFRAMES.map(tf => (
            <button
              key={tf}
              role="tab"
              aria-selected={tf === timeframe}
              onClick={() => onTimeframeChange(tf)}
              className={cn(
                'rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors',
                tf === timeframe ? 'bg-primary/25 text-primary' : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
              )}
            >
              {tf}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <button
            onClick={() => setShowSma20(v => !v)}
            className={cn('rounded-lg px-2 py-1 text-[11px] font-medium transition-colors', showSma20 ? 'bg-amber-400/15 text-amber-600 dark:text-amber-300' : 'text-muted-foreground hover:bg-muted/70')}
            aria-pressed={showSma20}
          >
            SMA 20
          </button>
          <button
            onClick={() => setShowSma50(v => !v)}
            className={cn('rounded-lg px-2 py-1 text-[11px] font-medium transition-colors', showSma50 ? 'bg-sky-400/15 text-sky-600 dark:text-sky-300' : 'text-muted-foreground hover:bg-muted/70')}
            aria-pressed={showSma50}
          >
            SMA 50
          </button>
        </div>
      </div>

      <div className="relative h-[380px] sm:h-[440px]">
        <div ref={containerRef} className="h-full w-full" />
        {(loading || queryLoading) && !error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/60 backdrop-blur-sm">
            <div className="shimmer h-full w-full" />
            <span className="absolute text-xs text-muted-foreground">Loading real candles…</span>
          </div>
        )}
        {error && !loading && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
            <div>
              <p className="text-sm text-muted-foreground">{error}</p>
              <button onClick={() => { setLoading(true); setError(null); refetch() }} className="mt-3 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-muted/70">
                Retry fetch
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="flex items-center justify-between border-t border-border px-3 py-2 text-[10px] text-muted-foreground">
        <span>{coverage ? `Real OHLCV · ${coverage}` : 'Real OHLCV data'}</span>
        <span>TradingView Lightweight Charts · live LTP line {marketOpen ? 'pulsing' : '(market closed — last close)'}</span>
      </div>
    </div>
  )
}
