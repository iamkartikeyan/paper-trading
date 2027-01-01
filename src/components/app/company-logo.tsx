'use client'

/**
 * CompanyLogo — real corporate logo with a three-tier fallback so every
 * stock, fund holding and news row always carries a real visual identity:
 *
 *   1. Local logo pack  /logos/{SYMBOL}.png   (downloaded, instant, offline)
 *   2. Clearbit CDN     logo.clearbit.com     (end-user internet fallback)
 *   3. Branded monogram                       (always works, never blank)
 *
 * Symbols are canonicalised ("RELIANCE.NS" → "RELIANCE") before lookup.
 */
import { useState } from 'react'
import { brandClass, companyKey, logoSlug } from '@shared/logo-domains'
import { cn } from '@/lib/utils'

function initialsFor(symbol: string, name?: string): string {
  const clean = (name ?? '').replace(/[^A-Za-z0-9 ]/g, ' ').trim()
  const words = clean.split(/\s+/).filter(w => w.length > 0 && !/^(Ltd|Limited|LLP|The|India|of|And|Industries|Company|Corporation|International|Enterprises)$/i.test(w))
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase()
  const base = (words[0] || companyKey(symbol)).replace(/[^A-Z0-9]/g, '')
  return base.slice(0, 2).toUpperCase()
}

type Stage = 'local' | 'monogram'

export function CompanyLogo({
  symbol,
  name,
  size = 32,
  className,
  rounded = 'rounded-lg',
}: {
  symbol: string
  name?: string
  size?: number
  className?: string
  rounded?: string
}) {
  const key = companyKey(symbol)
  const slug = logoSlug(key)
  const [stage, setStage] = useState<Stage>(() => (symbol.startsWith('^') ? 'monogram' : 'local'))
  const initials = initialsFor(symbol, name)

  // 1 — local logo pack
  if (stage === 'local') {
    return (
      <img
        src={`/logos/${slug}.png`}
        alt={`${name ?? key} logo`}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        onError={() => setStage('monogram')}
        className={cn('shrink-0 bg-white object-contain p-[2px] ring-1 ring-border/70 dark:bg-white', rounded, className)}
        style={{ width: size, height: size }}
      />
    )
  }

  // 2 — branded monogram (clean fallback whenever local PNG is unavailable)
  return (
    <span
      role="img"
      aria-label={`${name ?? key} logo`}
      className={cn(
        'flex shrink-0 items-center justify-center bg-gradient-to-br font-[family-name:var(--font-display)] font-extrabold text-white shadow-sm',
        brandClass(key),
        rounded,
        className
      )}
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.42)) }}
    >
      {initials}
    </span>
  )
}
