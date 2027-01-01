/** Indian-market formatting helpers. */

const inr2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const inr0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })

export function formatINR(value: number | string | null | undefined, opts?: { decimals?: number }): string {
  if (value == null || Number.isNaN(Number(value))) return '—'
  const n = Number(value)
  if (opts?.decimals === 0) return inr0.format(n)
  return inr2.format(n)
}

export function formatMoney(value: number | string | null | undefined, opts?: { decimals?: number }): string {
  if (value == null || Number.isNaN(Number(value))) return '—'
  const n = Number(value)
  const sign = n < 0 ? '-' : ''
  return `${sign}₹${formatINR(Math.abs(n), opts)}`
}

/** compact ₹1.23L / ₹4.56Cr / ₹78.9K */
export function formatCompactINR(value: number | string | null | undefined): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  const abs = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)}Cr`
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)}L`
  if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(1)}K`
  return `${sign}₹${abs.toFixed(0)}`
}

export function formatPct(value: number | string | null | undefined, opts?: { sign?: boolean }): string {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value))
  if (value == null || !Number.isFinite(n)) return '—'
  const sign = opts?.sign && n > 0 ? '+' : ''
  return `${sign}${n.toFixed(2)}%`
}

export function formatQty(value: number | string | null | undefined): string {
  if (value == null) return '—'
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value))
  if (!Number.isFinite(n)) return '—'
  return inr0.format(n)
}

export function formatUSDMoney(value: number | string | null | undefined): string {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value))
  if (value == null || !Number.isFinite(n)) return '—'
  return `$${n.toFixed(2)}`
}

/** currency-aware money for a symbol */
export function formatSymbolMoney(symbol: string, value: number | string | null | undefined): string {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value))
  if (value == null || !Number.isFinite(n)) return '—'
  return symbol.endsWith('.NS') || symbol.endsWith('.BO') || symbol.startsWith('^N') || symbol.startsWith('^B')
    ? formatMoney(n)
    : formatUSDMoney(n)
}

export function formatTimeIST(ts: number | string | Date | null | undefined): string {
  if (ts == null) return '—'
  const d = new Date(ts)
  return d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false })
}

export function formatDateTimeIST(ts: number | string | Date | null | undefined): string {
  if (ts == null) return '—'
  const d = new Date(ts)
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export function timeAgo(ts: number | string | Date | null | undefined): string {
  if (ts == null) return '—'
  const then = new Date(ts).getTime()
  const diff = Date.now() - then
  if (diff < 0) return 'just now'
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  return `${d}d ago`
}

export function pnlColor(value: number | string | null | undefined): string {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value))
  if (value == null || !Number.isFinite(n) || n === 0) return 'text-muted-foreground'
  return n > 0 ? 'text-up' : 'text-down'
}

/** strip exchange suffix for display: RELIANCE.NS → RELIANCE */
export function prettySymbol(symbol: string): string {
  return symbol.replace(/\.NS$|\.BO$/i, '')
}

export function symbolCurrency(symbol: string): 'INR' | 'USD' {
  return symbol.endsWith('.NS') || symbol.endsWith('.BO') || symbol.startsWith('^N') || symbol.startsWith('^B') ? 'INR' : 'USD'
}
