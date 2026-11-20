/**
 * Deterministic PRNG utilities for the local live market engine.
 * Every price in the simulation is a PURE function of (symbol, timestamp):
 * identical across processes, restarts and refreshes.
 */

/** 32-bit string hash (FNV-1a variant) */
export function hashStr(s: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** mulberry32 PRNG — returns uniform [0,1) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Box-Muller gaussian N(0,1) from a uniform generator */
export function gaussian(rand: () => number): number {
  let u = 0
  let v = 0
  while (u === 0) u = rand()
  while (v === 0) v = rand()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

/** Seeded gaussian draw at a specific index (regenerates the stream deterministically) */
export function gaussAt(seed: number, index: number): number {
  const rand = mulberry32(seed)
  let v = 0
  for (let i = 0; i <= index; i++) v = gaussian(rand)
  return v
}

/** uniform draw at index in [0,1) */
export function unifAt(seed: number, index: number): number {
  const rand = mulberry32(seed)
  let v = 0
  for (let i = 0; i <= index; i++) v = rand()
  return v
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x))
}

export function round2(x: number): number {
  return Math.round(x * 100) / 100
}

/** IST helpers — all market time is IST (Asia/Kolkata, UTC+5:30) */
export const IST_OFFSET_MS = 5.5 * 3600 * 1000

/** integer day key in IST, e.g. 20261120 */
export function istDayKey(ts: number): number {
  const d = new Date(ts + IST_OFFSET_MS)
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate()
}

/** minutes elapsed since IST midnight for a timestamp */
export function istMinutesOfDay(ts: number): number {
  const d = new Date(ts + IST_OFFSET_MS)
  return d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60
}

/** ms timestamp of IST midnight for the day containing ts */
export function istDayStart(ts: number): number {
  return ts - ((ts + IST_OFFSET_MS) % 86400000)
}

/** IST date string YYYY-MM-DD */
export function istDateStr(ts: number): string {
  const d = new Date(ts + IST_OFFSET_MS)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

/** trading-day floor: weekend days roll back to Friday */
export function tradingDayFloor(ts: number): number {
  let t = istDayStart(ts)
  let d = new Date(t + IST_OFFSET_MS)
  let wd = d.getUTCDay()
  let back = 0
  while (wd === 0 || wd === 6) {
    back++
    t -= 86400000
    d = new Date(t + IST_OFFSET_MS)
    wd = d.getUTCDay()
  }
  return t
}
