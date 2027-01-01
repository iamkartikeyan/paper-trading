/**
 * Angel One SmartAPI provider — tier-1 real-time source (env-gated, optional).
 *
 * Activates ONLY when all four credentials are present (either naming works):
 *   ANGEL_API_KEY      (or API_KEY)
 *   ANGEL_CLIENT_CODE  (or CLIENT_CODE)
 *   ANGEL_PIN          (or PIN)
 *   ANGEL_TOTP_SECRET  (or TOTP_SECRET)
 *
 * Behaviour:
 *  - logs in via SmartAPI.generateSession (TOTP inline, RFC 6238 — no extra deps)
 *  - streams WebSocketV2 LTP ticks (mode 1) for the tracked NSE universe
 *  - token map built from Angel's public scrip master, cached to disk
 *  - watchdog: silent >60s during market hours → reconnect; session re-auth
 *    every ~7.5h (Angel sessions expire daily)
 *  - every failure is caught: angel going down only means yahoo takes over
 */
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import type { ProviderQuote } from '@shared/providers/market-data'
import { getMarketStatus } from '@shared/market-hours'
import { providerHealth } from './resolver'

const DATA_DIR = path.join(process.cwd(), 'data')
const TOKEN_CACHE = path.join(DATA_DIR, 'angel-tokens.json')
const SCRIP_MASTER_URL = 'https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json'
/** base symbol (without .NS) → SmartAPI token */
const tokenMap = new Map<string, string>()

export function angelEnv() {
  return {
    apiKey: process.env.ANGEL_API_KEY ?? process.env.API_KEY ?? '',
    clientCode: process.env.ANGEL_CLIENT_CODE ?? process.env.CLIENT_CODE ?? '',
    pin: process.env.ANGEL_PIN ?? process.env.PIN ?? '',
    totpSecret: process.env.ANGEL_TOTP_SECRET ?? process.env.TOTP_SECRET ?? '',
  }
}

export function angelConfigured(): boolean {
  const e = angelEnv()
  return !!(e.apiKey && e.clientCode && e.pin && e.totpSecret)
}

// ---------------------------------------------------------------------------
// TOTP (RFC 6238, SHA-1, 30s step, 6 digits) — inline, no dependency
// ---------------------------------------------------------------------------

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function base32Decode(input: string): Buffer {
  const clean = input.replace(/=+$/, '').toUpperCase().replace(/\s/g, '')
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of clean) {
    const idx = B32.indexOf(ch)
    if (idx === -1) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

export function generateTotp(secretBase32: string, step = 30, digits = 6): string {
  const key = base32Decode(secretBase32)
  const counter = Math.floor(Date.now() / 1000 / step)
  const buf = Buffer.alloc(8)
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0)
  buf.writeUInt32BE(counter >>> 0, 4)
  const hmac = crypto.createHmac('sha1', key).update(buf).digest()
  const off = hmac[hmac.length - 1] & 0xf
  const code =
    (((hmac[off] & 0x7f) << 24) | (hmac[off + 1] << 16) | (hmac[off + 2] << 8) | hmac[off + 3]) % 10 ** digits
  return String(code).padStart(digits, '0')
}

// ---------------------------------------------------------------------------
// Scrip master → token map (cached on disk, refreshed weekly)
// ---------------------------------------------------------------------------

/**
 * Yahoo/venue symbol → current Angel scrip base symbol (renames, demergers).
 * Kept in one place so the feed never silently misses a big name.
 */
const ANGEL_OVERRIDES: Record<string, string> = {
  ZOMATO: 'ETERNAL', // Zomato Ltd renamed Eternal Ltd (2025)
  TATAMOTORS: 'TMPV', // Tata Motors PV scrip post Oct-2025 demerger
}
// NOTE: ICICIPRULI / LTIM / GBFOODS are absent from Angel's current master —
// they stay on Yahoo tier automatically (resolver covers them, no action needed).

function applyOverrides(): void {
  for (const [from, to] of Object.entries(ANGEL_OVERRIDES)) {
    const tok = tokenMap.get(to)
    if (tok && !tokenMap.has(from)) tokenMap.set(from, tok)
  }
}

async function ensureTokenMap(symbols: string[]): Promise<void> {
  if (tokenMap.size > 0) return
  try {
    if (fs.existsSync(TOKEN_CACHE)) {
      const cached = JSON.parse(fs.readFileSync(TOKEN_CACHE, 'utf8')) as { fetchedAt: number; map: Record<string, string> }
      if (Date.now() - cached.fetchedAt < 7 * 24 * 3600 * 1000 && Object.keys(cached.map).length > 0) {
        for (const [k, v] of Object.entries(cached.map)) tokenMap.set(k, v)
        applyOverrides()
        console.log(`[angel] token map from cache (${tokenMap.size} symbols)`)
        return
      }
    }
  } catch {
    /* refetch below */
  }
  console.log('[angel] fetching scrip master (~30MB, one-off)…')
  const res = await fetch(SCRIP_MASTER_URL, { signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw new Error(`scrip master HTTP ${res.status}`)
  const scrips = (await res.json()) as Array<{ exch_seg?: string; exchSeg?: string; symbol: string; token: string; name: string; instrumenttype?: string }>
  // NSE scrip master uses snake_case: exch_seg="NSE", symbol="SBIN-EQ" (series EQ/BE/BZ/SM/ST/…)
  const SERIES_RE = /-(EQ|BE|BZ|SM|ST|SG|IL|IQ|IV|IS|GS|GF|RE|RR|RP|W3|WE|WF|WG|WH|WI|WJ|WK|WL|WM|WN|WO|WP|WQ|WR|X1|X2|X3|X4|X5|X6|X7|X8|X9|XA|XB|XC|XD|XE|XF|XG|XH|XI|XJ|XK|XL|XM|XN|XO|XP|XQ|XR|XS|XT|XU|XV|XW|XX|XY|XZ|Y1|YA|YB|YC|YD|YE|YF|YG|YH|YI|YJ|YK|YL|YM|YN|YO|YP|YQ|YR|YS|YT|YU|YV|YW|YX|YY|YZ)$/i
  for (const s of scrips) {
    const seg = s.exch_seg ?? s.exchSeg
    if (seg !== 'NSE') continue
    if (s.instrumenttype && s.instrumenttype !== '' && s.instrumenttype !== 'EQ') continue // indices/derivatives excluded
    const base = s.symbol.replace(SERIES_RE, '')
    // prefer plain -EQ series; keep the first token seen per base symbol
    if (!tokenMap.has(base)) tokenMap.set(base, s.token)
  }
  applyOverrides()
  if (tokenMap.size === 0) throw new Error('scrip master parsed but produced 0 tokens')
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
    fs.writeFileSync(TOKEN_CACHE, JSON.stringify({ fetchedAt: Date.now(), map: Object.fromEntries(tokenMap) }))
  } catch {
    /* cache write is best-effort */
  }
  console.log(`[angel] scrip master parsed — ${tokenMap.size} NSE EQ tokens`)
}

// ---------------------------------------------------------------------------
// Feed
// ---------------------------------------------------------------------------

type OnLtp = (symbol: string, ltp: number, providerTs: number) => void

let running = false
let lastTickAt = 0
 
let smartApi: any = null
 
let angelWs: any = null
let reauthTimer: NodeJS.Timeout | null = null
let watchdogTimer: NodeJS.Timeout | null = null

async function loginAndSubscribe(symbols: string[], onLtp: OnLtp): Promise<void> {
  const env = angelEnv()
  const { SmartAPI, WebSocketV2 } = await import('smartapi-javascript')

  await ensureTokenMap(symbols)
  primeTokenToSymbol(symbols)
  const tokens = symbols
    .map(s => tokenMap.get(s.replace(/\.NS$/i, '')))
    .filter((t): t is string => !!t)
  providerHealth.angel.tokens = tokens.length
  if (tokens.length === 0) throw new Error('no symbol→token mappings resolved')

  smartApi = new SmartAPI({ api_key: env.apiKey })
  const session = await smartApi.generateSession(env.clientCode, env.pin, generateTotp(env.totpSecret))
  const data = session?.data ?? session
  if (!data?.jwtToken) throw new Error('generateSession returned no jwtToken')
  providerHealth.angel.nextReauthAt = Date.now() + 7.5 * 3600 * 1000

  try {
    angelWs?.close?.()
  } catch {
    /* previous socket already dead */
  }
  angelWs = new WebSocketV2({
    jwttoken: data.jwtToken,
    apikey: env.apiKey,
    clientcode: env.clientCode,
    feedtype: data.feedToken,
  })
  await angelWs.connect()

  // mode 1 = LTP; chunked subscribe keeps each message small
  const CHUNK = 100
  for (let i = 0; i < tokens.length; i += CHUNK) {
    angelWs.fetchData({
      correlationID: `tsim-${i}`,
      action: 1, // subscribe
      mode: 1,
      exchangeType: 1, // NSE CM
      tokens: tokens.slice(i, i + CHUNK),
    })
    await new Promise(r => setTimeout(r, 150))
  }

  angelWs.on('tick', (t: Record<string, unknown>) => {
    try {
      // "pong" heartbeat strings prove the socket is alive but carry no price data
      if (typeof t !== 'object' || t === null) {
        lastTickAt = Date.now()
        providerHealth.angel.lastTickAt = lastTickAt
        if (providerHealth.angel.status === 'connecting') providerHealth.angel.status = 'live'
        return
      }
      lastTickAt = Date.now()
      providerHealth.angel.lastTickAt = lastTickAt
      providerHealth.angel.status = 'live'
      providerHealth.angel.lastError = null
      const token = String(t['token'] ?? '').replace(/"/g, '')
      const symbol = tokenToSymbol.get(token)
      // SmartAPI streams LTP in paise
      const ltp = Number(t['last_traded_price']) / 100
      if (symbol && Number.isFinite(ltp) && ltp > 0) onLtp(symbol, ltp, lastTickAt)
    } catch {
      /* malformed tick — skip */
    }
  })
  angelWs.on('error', (err: unknown) => {
    console.warn('[angel] ws error:', err instanceof Error ? err.message : err)
  })
  angelWs.on('close', () => {
    if (running && Date.now() - lastTickAt > 5000) console.log('[angel] ws closed — watchdog will reconnect')
  })
}

/** reverse map, rebuilt whenever the feed starts */
const tokenToSymbol = new Map<string, string>()

/** reconnect if silent for 60s during market hours; re-auth on schedule */
function startWatchdog(symbols: string[], onLtp: OnLtp): void {
  if (watchdogTimer) clearInterval(watchdogTimer)
  watchdogTimer = setInterval(() => {
    if (!running) return
    const silent = Date.now() - lastTickAt > 60_000
    const dueReauth = Date.now() > providerHealth.angel.nextReauthAt
    if ((silent && getMarketStatus().isOpen) || dueReauth) {
      console.log(`[angel] watchdog: ${dueReauth ? 'scheduled re-auth' : 'silent feed — reconnecting'} (last tick ${Math.round((Date.now() - lastTickAt) / 1000)}s ago)`)
      providerHealth.angel.status = 'connecting'
      start(symbols, onLtp).catch(err => {
        providerHealth.angel.status = 'error'
        providerHealth.angel.lastError = err instanceof Error ? err.message : String(err)
        console.warn('[angel] watchdog reconnect failed:', providerHealth.angel.lastError)
      })
    }
  }, 20_000)
  if (reauthTimer) clearTimeout(reauthTimer)
}

export async function start(symbols: string[], onLtp: OnLtp): Promise<void> {
  if (!angelConfigured()) {
    const e = angelEnv()
    const missing = [
      !e.apiKey && 'ANGEL_API_KEY',
      !e.clientCode && 'ANGEL_CLIENT_CODE',
      !e.pin && 'ANGEL_PIN',
      !e.totpSecret && 'ANGEL_TOTP_SECRET',
    ].filter(Boolean) as string[]
    console.log(
      `[angel] disabled — missing ${missing.join(', ')}; NSE stays on yahoo (+sim/disk layers), US on finnhub/yahoo`
    )
    return
  }
  if (!process.env.ANGEL_API_KEY && process.env.API_KEY) {
    console.log('[angel] using generic env names (API_KEY/CLIENT_CODE/PIN/TOTP_SECRET)')
  }
  running = true
  providerHealth.angel.enabled = true
  providerHealth.angel.status = 'connecting'
  try {
    await loginAndSubscribe(symbols, onLtp)
    providerHealth.angel.status = 'live'
    console.log(`[angel] WebSocketV2 live — ${providerHealth.angel.tokens} tokens streaming`)
  } catch (err) {
    providerHealth.angel.status = 'error'
    providerHealth.angel.lastError = err instanceof Error ? err.message : String(err)
    console.error('[angel] start failed (yahoo/sim continue):', providerHealth.angel.lastError)
    setTimeout(() => {
      if (running) start(symbols, onLtp).catch(() => {})
    }, 5000)
    return
  }
  startWatchdog(symbols, onLtp)
}

/** build the symbol→token reverse map before subscribing (called by ingest) */
export function primeTokenToSymbol(symbols: string[]): void {
  tokenToSymbol.clear()
  for (const s of symbols) {
    const base = s.replace(/\.NS$/i, '')
    const token = tokenMap.get(base)
    if (token) tokenToSymbol.set(token, s)
  }
}

export { tokenMap, tokenToSymbol }

/**
 * Merge a bare LTP tick into a full ProviderQuote — carries OHLC/volume/name
 * from the best known entry so the UI never loses context.
 */
export function mergeLtpIntoQuote(
  symbol: string,
  ltp: number,
  providerTs: number,
  prevFull: ProviderQuote | null,
  /** source market — angel ticks are NSE, finnhub trades are US */
  exchange = 'NSE'
): ProviderQuote {
  const prevClose = prevFull?.prevClose ?? ltp
  const open = prevFull?.open ?? ltp
  const currency = prevFull?.currency ?? (exchange === 'US' ? 'USD' : 'INR')
  return {
    symbol,
    ltp,
    change: Math.round((ltp - prevClose) * 100) / 100,
    changePct: prevClose ? Math.round(((ltp - prevClose) / prevClose) * 10000) / 100 : 0,
    prevClose,
    open,
    dayHigh: Math.max(prevFull?.dayHigh ?? ltp, ltp),
    dayLow: Math.min(prevFull?.dayLow ?? ltp, ltp),
    volume: prevFull?.volume ?? 0,
    ts: providerTs,
    currency,
    exchange,
    ...(prevFull?.name != null ? { name: prevFull.name } : {}),
    ...(prevFull?.fiftyTwoWeekHigh != null ? { fiftyTwoWeekHigh: prevFull.fiftyTwoWeekHigh } : {}),
    ...(prevFull?.fiftyTwoWeekLow != null ? { fiftyTwoWeekLow: prevFull.fiftyTwoWeekLow } : {}),
  }
}
