'use client'

import { motion, useReducedMotion } from 'framer-motion'
import { useMemo } from 'react'
import { useCountUp, useFlash } from '@/hooks/use-motion'
import { formatINR, formatPct, pnlColor } from '@/lib/format'
import { numOrNull, num } from '@/lib/num'
import { cn } from '@/lib/utils'

/** Spring count-up number with INR/percent formatting. */
export function AnimatedNumber({
  value,
  format = 'inr',
  className,
  decimals,
}: {
  value: number | null | undefined
  format?: 'inr' | 'pct' | 'raw' | 'inr0'
  className?: string
  decimals?: number
}) {
  const reduce = useReducedMotion()
  const display = useCountUp(value ?? 0, { reduced: !!reduce })
  if (value == null || !Number.isFinite(value)) return <span className={className}>—</span>
  const shown = reduce ? value : display
  return (
    <span className={cn('num', className)}>
      {format === 'inr' && `₹${formatINR(shown)}`}
      {format === 'inr0' && `₹${formatINR(shown, { decimals: 0 })}`}
      {format === 'pct' && formatPct(shown, { sign: true })}
      {format === 'raw' && (decimals != null ? shown.toFixed(decimals) : Math.round(shown).toLocaleString('en-IN'))}
    </span>
  )
}

/** Price cell that flashes green/red on every change. */
export function PriceCell({
  value,
  format = 'inr',
  className,
  prefix,
  suffix,
}: {
  value: number | string | null | undefined
  format?: 'inr' | 'raw' | 'usd'
  className?: string
  prefix?: string
  suffix?: string
}) {
  const v = numOrNull(value)
  const flash = useFlash(v)
  if (v == null) return <span className={cn('num text-muted-foreground', className)}>—</span>
  return (
    <span
      className={cn(
        'num inline-block rounded px-1 transition-colors',
        flash === 'up' && 'flash-up',
        flash === 'down' && 'flash-down',
        className
      )}
    >
      {prefix}
      {format === 'inr' && `₹${formatINR(v)}`}
      {format === 'usd' && `$${v.toFixed(2)}`}
      {format === 'raw' && (Number.isInteger(v) ? v.toLocaleString('en-IN') : v.toFixed(2))}
      {suffix}
    </span>
  )
}

/** Change pill: +₹12.34 (+0.90%) colored green/red. */
export function ChangePill({ change, changePct, className, currency = 'INR' }: { change: number | string | null; changePct: number | string | null; className?: string; currency?: 'INR' | 'USD' }) {
  const c = numOrNull(change)
  const cp = numOrNull(changePct)
  if (c == null && cp == null) return <span className={cn('num text-muted-foreground text-xs', className)}>—</span>
  const up = (cp ?? 0) >= 0
  return (
    <span className={cn('num text-xs font-medium', up ? 'text-up' : 'text-down', className)}>
      {c != null ? `${up ? '+' : ''}${currency === 'INR' ? `₹${formatINR(c)}` : `$${c.toFixed(2)}`} ` : ''}
      {cp != null ? `(${up ? '+' : ''}${cp.toFixed(2)}%)` : ''}
    </span>
  )
}

/** Inline SVG sparkline (used on the dashboard portfolio card). */
export function Sparkline({ data, width = 220, height = 56, className }: { data: number[]; width?: number; height?: number; className?: string }) {
  if (data.length < 2) {
    return (
      <div className={cn('flex items-center justify-center text-xs text-muted-foreground', className)} style={{ width, height }}>
        collecting data…
      </div>
    )
  }
  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min || 1
  const step = width / (data.length - 1)
  const pts = data.map((v, i) => `${(i * step).toFixed(1)},${(height - 4 - ((v - min) / range) * (height - 8)).toFixed(1)}`)
  const up = data[data.length - 1] >= data[0]
  const stroke = up ? '#10b981' : '#ef4444'
  return (
    <svg width={width} height={height} className={className} role="img" aria-label="portfolio value sparkline">
      <motion.polyline
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1, ease: 'easeOut' }}
        points={pts.join(' ')}
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polygon points={`0,${height} ${pts.join(' ')} ${width},${height}`} fill={stroke} opacity="0.08" />
    </svg>
  )
}

/** Order status chip with per-state styling and pulse. */
export function StatusChip({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string; pulse?: boolean }> = {
    PENDING: { label: 'Pending', cls: 'bg-amber-500/15 text-amber-accent border-amber-500/30', pulse: true },
    QUEUED: { label: 'Queued', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30', pulse: true },
    OPEN: { label: 'Open', cls: 'bg-amber-500/15 text-amber-accent border-amber-500/30', pulse: true },
    PARTIALLY_FILLED: { label: 'Partial', cls: 'bg-primary/10 text-primary border-primary/30', pulse: true },
    FILLED: { label: 'Filled', cls: 'bg-up/15 text-up border-up/30' },
    CANCELLED: { label: 'Cancelled', cls: 'bg-muted/70 text-muted-foreground border-border' },
    REJECTED: { label: 'Rejected', cls: 'bg-down/15 text-down border-down/30' },
    EXPIRED: { label: 'Expired', cls: 'bg-muted/70 text-muted-foreground border-border' },
  }
  const cfg = map[status] ?? { label: status, cls: 'bg-muted/70 text-muted-foreground border-border' }
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium', cfg.cls, cfg.pulse && 'chip-open')}>
      {cfg.label}
    </span>
  )
}

/** Animated donut for portfolio allocation. */
export function DonutChart({ slices, size = 200 }: { slices: Array<{ label: string; value: number; color: string }>; size?: number }) {
  const total = slices.reduce((s, x) => s + x.value, 0)
  const arcs = useMemo(() => {
    if (total <= 0) return []
    const radius = size / 2 - 14
    const circumference = 2 * Math.PI * radius
    let acc = 0
    return slices.map((s, i) => {
      const dash = (s.value / total) * circumference
      const arc = { key: s.label, i, dash, offset: acc, circumference }
      acc += dash
      return arc
    })
  }, [slices, total, size])
  if (total <= 0) return null
  const radius = size / 2 - 14
  return (
    <svg width={size} height={size} role="img" aria-label="allocation chart" className="-rotate-90">
      {arcs.map(a => (
        <motion.circle
          key={a.key}
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={slices.find(s => s.label === a.key)?.color}
          strokeWidth="18"
          strokeLinecap="butt"
          initial={{ strokeDasharray: `0 ${a.circumference}`, strokeDashoffset: 0 }}
          animate={{ strokeDasharray: `${Math.max(a.dash - 2, 0)} ${a.circumference}`, strokeDashoffset: -a.offset }}
          transition={{ duration: 0.9, delay: a.i * 0.08, ease: 'easeOut' }}
        />
      ))}
    </svg>
  )
}

/** Friendly animated empty state (pure SVG — no lottie dep). */
export function EmptyState({ title, body, action, icon = 'chart' }: { title: string; body: string; action?: React.ReactNode; icon?: 'chart' | 'box' | 'bell' | 'search' }) {
  const paths: Record<string, React.ReactNode> = {
    chart: (
      <>
        <polyline points="6,30 16,18 24,24 36,10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="36" cy="10" r="3" fill="currentColor" />
      </>
    ),
    box: (
      <>
        <path d="M8 16 L22 8 L36 16 L36 32 L22 40 L8 32 Z" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M8 16 L22 24 L36 16 M22 24 L22 40" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
      </>
    ),
    bell: (
      <>
        <path d="M22 6 C14 6 10 12 10 19 L10 28 L6 33 L38 33 L34 28 L34 19 C34 12 30 6 22 6 Z" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M17 37 C17 40 19 42 22 42 C25 42 27 40 27 37" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      </>
    ),
    search: (
      <>
        <circle cx="20" cy="20" r="11" fill="none" stroke="currentColor" strokeWidth="2.5" />
        <line x1="29" y1="29" x2="38" y2="38" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      </>
    ),
  }
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border py-12 text-center"
    >
      <motion.svg
        width="44"
        height="44"
        viewBox="0 0 44 44"
        className="text-primary/80"
        animate={{ y: [0, -5, 0] }}
        transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
      >
        {paths[icon]}
      </motion.svg>
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">{body}</p>
      </div>
      {action}
    </motion.div>
  )
}

/** P&L text with color. */
export function PnlText({ value, format = 'inr', className, sign = true }: { value: number | null | undefined; format?: 'inr' | 'pct'; className?: string; sign?: boolean }) {
  const color = pnlColor(value)
  if (value == null || !Number.isFinite(value)) return <span className={cn('num text-muted-foreground', className)}>—</span>
  return (
    <span className={cn('num font-medium', color, className)}>
      {format === 'inr' ? `${value > 0 && sign ? '+' : ''}${value < 0 ? '-' : ''}₹${formatINR(Math.abs(value))}` : formatPct(value, { sign })}
    </span>
  )
}

/** Skeleton shimmer block. */
export function SkeletonBox({ className }: { className?: string }) {
  return <div className={cn('shimmer rounded-lg', className)} />
}
