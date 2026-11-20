/**
 * TradeSim Pro brand — custom logo mark + wordmark lockup.
 *
 * Mark: three ascending candlesticks with a breakout arrow, inside an
 * emerald gradient tile (the app's brand color #00a37a → deep green).
 * Wordmark: "TradeSim" with "Sim" in brand green, and "Pro" as a compact
 * gradient chip — a text treatment unique to TradeSim Pro.
 */
import { cn } from '@/lib/utils'

export function BrandMark({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="TradeSim Pro logo" className={className}>
      <defs>
        <linearGradient id="tsm-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#00C296" />
          <stop offset="0.55" stopColor="#00A37A" />
          <stop offset="1" stopColor="#0B6E57" />
        </linearGradient>
      </defs>
      {/* gradient tile */}
      <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#tsm-bg)" />
      {/* ascending candlesticks (wick + body) */}
      <g fill="#ffffff" opacity="0.92">
        <rect x="17.25" y="32" width="1.5" height="23" rx="0.75" />
        <rect x="14" y="37" width="8" height="13" rx="2" />
        <rect x="29.25" y="24" width="1.5" height="23" rx="0.75" />
        <rect x="26" y="29" width="8" height="14" rx="2" />
        <rect x="41.25" y="15" width="1.5" height="24" rx="0.75" />
        <rect x="38" y="20" width="8" height="15" rx="2" />
      </g>
      {/* breakout trend arrow */}
      <path d="M10 47 L23 37 L32 42 L44 26" fill="none" stroke="#ffffff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      <polygon points="48,21 47,31.5 38.2,24.9" fill="#ffffff" />
    </svg>
  )
}

/** Unique "TradeSim Pro" text treatment — "Sim" in brand green, "Pro" in a gradient chip. */
export function BrandText({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap font-[family-name:var(--font-display)] font-extrabold leading-none tracking-tight', className)}>
      <span>
        Trade<span className="text-primary">Sim</span>
      </span>
      <span className="gradient-primary inline-block rounded-md px-1.5 py-0.5 text-[0.62em] font-extrabold uppercase tracking-wider text-white">
        Pro
      </span>
    </span>
  )
}

/** Full horizontal lockup — mark + wordmark + optional tagline. */
export function BrandWordmark({ size = 36, tagline, className }: { size?: number; tagline?: string; className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <BrandMark size={size} className="shrink-0 drop-shadow-md" />
      <span className="flex min-w-0 flex-col justify-center gap-0.5">
        <BrandText className="text-[15px]" />
        {tagline && <span className="text-[10px] text-muted-foreground">{tagline}</span>}
      </span>
    </span>
  )
}
