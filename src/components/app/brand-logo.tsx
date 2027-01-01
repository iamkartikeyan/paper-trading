
/**
 * Rehearo brand — custom logo mark + theme-aware horizontal wordmark lockup.
 *
 * Uses the user's brand assets in /public/brand/:
 *  - logo-mark.png  (Mint Heart with Sparkle Swoosh — compact/favicon/collapsed mark)
 *  - logo-light.png (Rehearo Heart Logo — light mode)
 *  - logo-dark.png  (Rehearo Heart Logo — dark mode)
 */
import { cn } from '@/lib/utils'

export function BrandMark({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <img
      src="/brand/logo-mark.png"
      alt="Rehearo logo"
      width={size}
      height={size}
      className={cn('shrink-0 object-contain', className)}
      style={{ width: size, height: size }}
    />
  )
}

/** Theme-aware full horizontal Rehearo logo (includes heart mark + wordmark). */
export function BrandFullLogo({ height = 34, className }: { height?: number; className?: string }) {
  const width = Math.round(height * 3)
  return (
    <span className={cn('inline-flex shrink-0 items-center', className)}>
      <img
        src="/brand/logo-light.png"
        alt="Rehearo"
        width={width}
        height={height}
        className="block w-auto object-contain dark:hidden"
        style={{ height }}
      />
      <img
        src="/brand/logo-dark.png"
        alt="Rehearo"
        width={width}
        height={height}
        className="hidden w-auto object-contain dark:block"
        style={{ height }}
      />
    </span>
  )
}

/** Wordmark lockup — renders the Rehearo full logo cleanly. */
export function BrandText({ className }: { className?: string }) {
  return <BrandFullLogo height={30} className={className} />
}

/** Full lockup — horizontal Rehearo logo + optional tagline. */
export function BrandWordmark({ size = 36, tagline, className }: { size?: number; tagline?: string; className?: string }) {
  return (
    <span className={cn('inline-flex flex-col justify-center gap-0.5', className)}>
      <BrandFullLogo height={size} />
      {tagline && <span className="text-[11px] text-muted-foreground">{tagline}</span>}
    </span>
  )
}
