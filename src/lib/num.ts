/**
 * Defensive numeric coercion — the single gate through which every
 * API / websocket / localStorage / seed value must pass before any
 * arithmetic or `.toFixed()` formatting in the UI.
 *
 * Why: Prisma Decimal fields, JSON payloads from fallback layers and
 * cached localStorage blobs can surface numbers as strings ("1377.50").
 * Calling `.toFixed()` on a string throws "toFixed is not a function"
 * and crashes the whole React tree. This module makes that impossible.
 */

/** Coerce any scalar to a finite number (strings included). 0 for null/NaN. */
export function num(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  if (typeof value === 'string') {
    const n = Number.parseFloat(value.replace(/,/g, '').replace(/₹|%/g, ''))
    return Number.isFinite(n) ? n : 0
  }
  if (typeof value === 'boolean') return value ? 1 : 0
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/** Coerce like num() but returns null for null/undefined/NaN (renders as "—"). */
export function numOrNull(value: unknown): number | null {
  if (value == null) return null
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value))
  return Number.isFinite(n) ? n : null
}

/** Fixed decimals on any scalar — never throws. */
export function fmt(value: unknown, decimals = 2): string {
  return num(value).toFixed(decimals)
}
