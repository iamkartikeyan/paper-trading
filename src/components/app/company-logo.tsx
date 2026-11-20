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
import { LOGO_DOMAINS, brandClass, companyKey, logoSlug } from '@shared/logo-domains'
import { cn } from '@/lib/utils'

function initialsFor(symbol: string, name?: string): string {
  const clean = (name ?? '').replace(/[^A-Za-z ]/g, ' ').trim()
  const words = clean.split(/\s+/).filter(w => w.length > 1 && !/^(Ltd|LLP|The|India|of|And|Industries|Company|Corporation|International|Enterprises)$/i.test(w))
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase()
  const base = companyKey(symbol).replace(/[^A-Z0-9]/g, '')
  return base.slice(0, 2).toUpperCase()
}

type Stage = 'local' | 'cdn' | 'monogram'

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
  const [stage, setStage] = useState<Stage>('local')
  const key = companyKey(symbol)
  const slug = logoSlug(key)
  const domain = LOGO_DOMAINS[key]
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
        onError={() => setStage(domain ? 'cdn' : 'monogram')}
        className={cn('shrink-0 bg-white object-contain ring-1 ring-border/60 dark:bg-[#1e2126]', rounded, className)}
        style={{ width: size, height: size }}
      />
    )
  }

  // 2 — Clearbit CDN (real corporate logo, works on the public internet)
  if (stage === 'cdn' && domain) {
    return (
      <img
        src={`https://logo.clearbit.com/${domain}?size=128`}
        alt={`${name ?? key} logo`}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        onError={() => setStage('monogram')}
        className={cn('shrink-0 bg-white object-contain shadow-sm ring-1 ring-border/60 dark:bg-white/90', rounded, className)}
        style={{ width: size, height: size }}
      />
    )
  }

  // 3 — branded monogram (final fallback)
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
      style={{ width: size, height: size, fontSize: Math.max(9, size * 0.36) }}
    >
      {initials}
    </span>
  )
}
