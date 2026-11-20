/**
 * Tracked symbol universe — SYMBOL NAMES ONLY (never prices).
 * Quotes for these symbols come from the active provider (real upstream or
 * the always-on local engine).
 */
import { INDEX_SYMBOLS as IDX, NSE_SYMBOLS, US_SYMBOLS_LIST } from './instruments-data'

export const INDEX_SYMBOLS = [...IDX, '^GSPC', '^IXIC', '^DJI', '^N225', '^HSI'] as const

export const INDEX_META: Record<string, { label: string; short: string }> = {
  '^NSEI': { label: 'NIFTY 50', short: 'NIFTY' },
  '^BSESN': { label: 'SENSEX', short: 'SENSEX' },
  '^NSEBANK': { label: 'BANK NIFTY', short: 'BANKNIFTY' },
  '^GSPC': { label: 'S&P 500', short: 'S&P 500' },
  '^IXIC': { label: 'NASDAQ', short: 'NASDAQ' },
  '^DJI': { label: 'DOW JONES', short: 'DOW' },
  '^N225': { label: 'NIKKEI 225', short: 'NIKKEI' },
  '^HSI': { label: 'HANG SENG', short: 'HANG SENG' },
}

/** Full NSE universe from the instruments dataset (130+ names). */
export const NSE_UNIVERSE: string[] = NSE_SYMBOLS

/** Popular US symbols for the optional US toggle. */
export const US_UNIVERSE: string[] = US_SYMBOLS_LIST

export function isIndexSymbol(symbol: string): boolean {
  return (INDEX_SYMBOLS as readonly string[]).includes(symbol)
}
