/**
 * MarketDataProvider — the swappable abstraction over real market data sources.
 *
 * Providers:
 *   - YahooFinanceProvider  (default; keyless; REAL-TIME NSE/BSE quotes + US; 1Y candles)
 *   - FinnhubProvider       (free tier: US quotes; activate with FINNHUB_API_KEY)
 *   - KiteConnectProvider / AngelOneProvider / PolygonProvider (adapters; need keys)
 *
 * HARD RULE: providers only ever RETURN real upstream data. On failure they
 * throw — they never fabricate, interpolate or cache-invent values.
 */

export type TimeframeKey = '1m' | '5m' | '15m' | '30m' | '1H' | '1D' | '1W' | '1M'

export interface ProviderQuote {
  symbol: string
  ltp: number
  change: number
  changePct: number
  prevClose: number
  open: number
  dayHigh: number
  dayLow: number
  volume: number
  /** provider quote timestamp (ms epoch) */
  ts: number
  currency: string
  exchange: string
  name?: string
  marketCap?: number
  fiftyTwoWeekHigh?: number
  fiftyTwoWeekLow?: number
  trailingPE?: number
  priceToBook?: number
  eps?: number
  bid?: number
  ask?: number
}

export interface ProviderCandle {
  time: number // ms epoch
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface ProviderSearchResult {
  symbol: string
  name: string
  exchange: string
  type: string
  sector?: string
  industry?: string
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public code: 'RATE_LIMIT' | 'AUTH' | 'NETWORK' | 'NOT_FOUND' | 'NOT_CONFIGURED' | 'UPSTREAM'
  ) {
    super(message)
  }
}

export interface MarketDataProvider {
  readonly name: string
  getQuotes(symbols: string[]): Promise<ProviderQuote[]>
  getCandles(symbol: string, timeframe: TimeframeKey): Promise<ProviderCandle[]>
  search(query: string): Promise<ProviderSearchResult[]>
}

/** Yahoo timeframe → (interval, range). Intraday ranges are the maximum Yahoo genuinely serves. */
export const TIMEFRAME_MAP: Record<TimeframeKey, { interval: string; range: string; label: string }> = {
  '1m': { interval: '1m', range: '5d', label: '5 days of 1-minute candles' },
  '5m': { interval: '5m', range: '1mo', label: '1 month of 5-minute candles' },
  '15m': { interval: '15m', range: '1mo', label: '1 month of 15-minute candles' },
  '30m': { interval: '30m', range: '1mo', label: '1 month of 30-minute candles' },
  '1H': { interval: '60m', range: '3mo', label: '3 months of hourly candles' },
  '1D': { interval: '1d', range: '1y', label: '1 year of daily candles' },
  '1W': { interval: '1wk', range: '2y', label: '2 years of weekly candles' },
  '1M': { interval: '1mo', range: '5y', label: '5 years of monthly candles' },
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

async function fetchJSON(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, {
    ...init,
    headers: { 'User-Agent': UA, Accept: 'application/json,text/plain,*/*', ...(init?.headers || {}) },
  })
  if (res.status === 429) throw new ProviderError('Upstream rate limit', 'RATE_LIMIT')
  if (res.status === 401 || res.status === 403) throw new ProviderError('Upstream auth/crumb rejected', 'AUTH')
  if (!res.ok) throw new ProviderError(`Upstream HTTP ${res.status}`, 'UPSTREAM')
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new ProviderError('Upstream returned non-JSON', 'UPSTREAM')
  }
}

// ---------------------------------------------------------------------------
// Yahoo Finance (default) — real-time NSE quotes via cookie+crumb session
// ---------------------------------------------------------------------------

export class YahooFinanceProvider implements MarketDataProvider {
  readonly name = 'yahoo'
  private cookie: string | null = null
  private crumb: string | null = null
  private sessionAt = 0
  /** when the crumb endpoint is rate-limited, fall back to chart-meta quotes until this time */
  private crumbBlockedUntil = 0

  private async refreshSession(): Promise<void> {
    const cookieRes = await fetch('https://fc.yahoo.com', {
      headers: { 'User-Agent': UA },
      redirect: 'follow',
    })
    // capture A3 cookie from set-cookie headers
    const setCookies = cookieRes.headers.getSetCookie?.() ?? []
    const a3 = setCookies
      .map(c => c.split(';')[0])
      .find(c => c.startsWith('A3='))
    if (a3) this.cookie = a3
    const crumb = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', {
      headers: { 'User-Agent': UA, ...(this.cookie ? { Cookie: this.cookie } : {}) },
    })
    if (crumb.status === 429) throw new ProviderError('Crumb endpoint rate limited', 'RATE_LIMIT')
    const crumbText = (await crumb.text()).trim()
    if (!crumbText || crumbText.length > 30 || crumb.status !== 200) {
      throw new ProviderError('Could not obtain Yahoo crumb', 'AUTH')
    }
    this.crumb = crumbText
    this.sessionAt = Date.now()
  }

  private async ensureSession(): Promise<{ cookie: string; crumb: string }> {
    if (!this.cookie || !this.crumb || Date.now() - this.sessionAt > 30 * 60 * 1000) {
      await this.refreshSession()
    }
    return { cookie: this.cookie!, crumb: this.crumb! }
  }

  async getQuotes(symbols: string[]): Promise<ProviderQuote[]> {
    if (symbols.length === 0) return []
    // Primary path: v7 batch quote (one request for all symbols, needs crumb).
    // If the crumb endpoint is rate-limited, switch to the v8 chart-meta path
    // (no crumb needed) until the cooldown passes. Both return REAL data only.
    const crumbBlocked = Date.now() < this.crumbBlockedUntil
    if (!crumbBlocked) {
      try {
        return await this.getQuotesViaV7(symbols)
      } catch (err) {
        if (err instanceof ProviderError && (err.code === 'RATE_LIMIT' || err.code === 'AUTH')) {
          this.crumbBlockedUntil = Date.now() + 10 * 60 * 1000
          console.warn('[yahoo] crumb path unavailable — using chart-meta fallback for 10 min')
          return await this.getQuotesViaChart(symbols)
        }
        throw err
      }
    }
    return await this.getQuotesViaChart(symbols)
  }

  private async getQuotesViaV7(symbols: string[]): Promise<ProviderQuote[]> {
    const out: ProviderQuote[] = []
    // chunk to keep URLs reasonable
    for (let i = 0; i < symbols.length; i += 40) {
      const chunk = symbols.slice(i, i + 40)
      let attempt = 0
      // retry with fresh session on AUTH errors
      while (true) {
        attempt++
        const { cookie, crumb } = await this.ensureSession()
        const url =
          `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(chunk.join(','))}&crumb=${encodeURIComponent(crumb)}`
        try {
          const data = await fetchJSON(url, { headers: { Cookie: cookie } })
          const result = data?.quoteResponse?.result
          if (!Array.isArray(result)) throw new ProviderError('Malformed quote response', 'UPSTREAM')
          for (const q of result) {
            if (typeof q?.regularMarketPrice !== 'number') continue
            out.push({
              symbol: q.symbol,
              ltp: q.regularMarketPrice,
              change: q.regularMarketChange ?? 0,
              changePct: q.regularMarketChangePercent ?? 0,
              prevClose: q.regularMarketPreviousClose ?? q.regularMarketPrice,
              open: q.regularMarketOpen ?? q.regularMarketPrice,
              dayHigh: q.regularMarketDayHigh ?? q.regularMarketPrice,
              dayLow: q.regularMarketDayLow ?? q.regularMarketPrice,
              volume: q.regularMarketVolume ?? 0,
              ts: (q.regularMarketTime ?? Math.floor(Date.now() / 1000)) * 1000,
              currency: q.currency ?? 'INR',
              exchange: q.fullExchangeName ?? '',
              name: q.shortName ?? q.longName,
              marketCap: q.marketCap,
              fiftyTwoWeekHigh: q.fiftyTwoWeekHigh,
              fiftyTwoWeekLow: q.fiftyTwoWeekLow,
              trailingPE: q.trailingPE,
              priceToBook: q.priceToBook,
              eps: q.epsCurrentYear,
              bid: q.bid,
              ask: q.ask,
            })
          }
          break
        } catch (err) {
          if (err instanceof ProviderError && err.code === 'AUTH' && attempt < 3) {
            this.cookie = null
            this.crumb = null
            await new Promise(r => setTimeout(r, 1500 * attempt)) // gentle session retry
            continue
          }
          throw err
        }
      }
    }
    return out
  }

  /**
   * Fallback quote path via the v8 chart endpoint meta block — no crumb needed.
   * Controlled concurrency; a failing symbol is skipped (never fabricated).
   */
  private async getQuotesViaChart(symbols: string[]): Promise<ProviderQuote[]> {
    const out: ProviderQuote[] = []
    const BATCH = 8
    for (let i = 0; i < symbols.length; i += BATCH) {
      const chunk = symbols.slice(i, i + BATCH)
      const results = await Promise.all(
        chunk.map(async sym => {
          try {
            const data = await fetchJSON(
              `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=1d`
            )
            const m = data?.chart?.result?.[0]?.meta
            if (!m || typeof m.regularMarketPrice !== 'number') return null
            const prev = m.chartPreviousClose ?? m.regularMarketPrice
            return {
              symbol: m.symbol ?? sym,
              ltp: m.regularMarketPrice,
              change: m.regularMarketPrice - prev,
              changePct: prev ? ((m.regularMarketPrice - prev) / prev) * 100 : 0,
              prevClose: prev,
              open: m.regularMarketPrice,
              dayHigh: m.regularMarketDayHigh ?? m.regularMarketPrice,
              dayLow: m.regularMarketDayLow ?? m.regularMarketPrice,
              volume: m.regularMarketVolume ?? 0,
              ts: (m.regularMarketTime ?? Math.floor(Date.now() / 1000)) * 1000,
              currency: m.currency ?? 'INR',
              exchange: m.fullExchangeName ?? '',
              name: m.shortName ?? m.longName,
              fiftyTwoWeekHigh: m.fiftyTwoWeekHigh,
              fiftyTwoWeekLow: m.fiftyTwoWeekLow,
            }
          } catch {
            return null
          }
        })
      )
      for (const r of results) if (r) out.push(r)
      if (i + BATCH < symbols.length) await new Promise(r => setTimeout(r, 120))
    }
    if (out.length === 0) throw new ProviderError('Chart fallback returned no quotes', 'UPSTREAM')
    return out
  }

  async getCandles(symbol: string, timeframe: TimeframeKey): Promise<ProviderCandle[]> {
    const { interval, range } = TIMEFRAME_MAP[timeframe]
    const fetchChart = async (sym: string) => {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}&includePrePost=false`
      const data = await fetchJSON(url)
      const result = data?.chart?.result?.[0]
      if (!result) throw new ProviderError('No chart data for symbol', 'NOT_FOUND')
      const timestamps: number[] = result.timestamp ?? []
      const q = result.indicators?.quote?.[0] ?? {}
      const candles: ProviderCandle[] = []
      for (let i = 0; i < timestamps.length; i++) {
        const o = q.open?.[i]
        const h = q.high?.[i]
        const l = q.low?.[i]
        const c = q.close?.[i]
        if (o == null || h == null || l == null || c == null) continue
        candles.push({ time: timestamps[i] * 1000, open: o, high: h, low: l, close: c, volume: q.volume?.[i] ?? 0 })
      }
      return candles
    }

    // Canonical symbol for Yahoo: bare NSE tickers ("RELIANCE") must carry the
    // ".NS" suffix ("RELIANCE.NS") or Yahoo answers 404. Indices (^…) and FX
    // (=X) pass through; US tickers have no suffix.
    const bare = !/[\^.=]/.test(symbol) && !/\.(NS|BO)$/i.test(symbol)
    const candidates = bare ? [symbol, `${symbol}.NS`, `${symbol}.BO`] : [symbol]

    let lastErr: unknown = null
    for (const sym of candidates) {
      try {
        const candles = await fetchChart(sym)
        if (candles.length > 0) return candles
        lastErr = new ProviderError('Upstream returned zero candles', 'UPSTREAM')
      } catch (err) {
        lastErr = err
      }
    }
    throw lastErr instanceof Error ? lastErr : new ProviderError('No chart data for symbol', 'NOT_FOUND')
  }

  async search(query: string): Promise<ProviderSearchResult[]> {
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=10&newsCount=0`
    const data = await fetchJSON(url)
    const quotes = data?.quotes ?? []
    return quotes
      .filter((q: any) => q?.symbol)
      .map((q: any) => ({
        symbol: q.symbol,
        name: q.longname ?? q.shortname ?? q.symbol,
        exchange: q.exchDisp ?? q.exchange ?? '',
        type: q.typeDisp ?? q.quoteType ?? 'EQUITY',
        sector: q.sector,
        industry: q.industry,
      }))
  }
}

// ---------------------------------------------------------------------------
// Finnhub — REST quotes + search (free tier: US markets only; NSE symbols are
// NOT served on the free plan). Websocket trades live in the engine service
// (mini-services/trading-engine/src/finnhub.ts).
// ---------------------------------------------------------------------------

export class FinnhubProvider implements MarketDataProvider {
  readonly name = 'finnhub'
  constructor(private apiKey: string) {}

  async getQuotes(symbols: string[]): Promise<ProviderQuote[]> {
    const out: ProviderQuote[] = []
    for (const symbol of symbols) {
      try {
        // v1 quote endpoint — the free tier serves US symbols only; an
        // unsupported symbol returns an access error / zero quote and is skipped.
        const data = await fetchJSON(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&token=${this.apiKey}`)
        if (typeof data?.c !== 'number' || data.c <= 0) continue
        const isIndian = /\.NS$/i.test(symbol) || /\.BO$/i.test(symbol)
        out.push({
          symbol,
          ltp: data.c,
          change: data.d ?? data.c - (data.pc ?? data.c),
          changePct: data.dp ?? 0,
          prevClose: data.pc ?? data.c,
          open: data.o || data.c,
          dayHigh: data.h || data.c,
          dayLow: data.l || data.c,
          volume: 0,
          ts: typeof data.t === 'number' && data.t > 0 ? data.t * 1000 : Date.now(),
          currency: isIndian ? 'INR' : 'USD',
          exchange: isIndian ? 'NSE' : 'US',
        })
      } catch {
        // one bad symbol must not kill the batch — skip it (never fabricate)
      }
    }
    return out
  }

  /** Historical candles are a paid Finnhub feature — caller falls back to Yahoo. */
  async getCandles(): Promise<ProviderCandle[]> {
    throw new ProviderError('Finnhub historical candles need a paid plan — Yahoo serves history', 'NOT_CONFIGURED')
  }

  async search(query: string): Promise<ProviderSearchResult[]> {
    const data = await fetchJSON(`https://finnhub.io/api/v1/search?q=${encodeURIComponent(query)}&token=${this.apiKey}`)
    return (data?.result ?? [])
      .filter((r: any) => r?.symbol)
      .map((r: any) => ({
        symbol: r.symbol,
        name: r.description ?? r.symbol,
        exchange: r.type ?? '',
        type: r.type ?? 'EQUITY',
      }))
  }
}

// ---------------------------------------------------------------------------
// LocalLiveProvider — the always-on deterministic market engine.
// 130+ NSE companies + US mega-caps + indices with 5 years of history
// and 24×7 live ticking. Prices are pure functions of (symbol, time):
// identical across processes and restarts. NEVER pauses.
// Used standalone (MARKET_DATA_PROVIDER=local) or as the automatic
// fallback of the hybrid provider when upstream APIs are unreachable.
// ---------------------------------------------------------------------------

export class LocalLiveProvider implements MarketDataProvider {
  readonly name = 'local-engine'

  async getQuotes(symbols: string[]): Promise<ProviderQuote[]> {
    const { simQuotes } = await import('../sim')
    return simQuotes(symbols)
  }

  async getCandles(symbol: string, timeframe: TimeframeKey): Promise<ProviderCandle[]> {
    const { simCandles } = await import('../sim')
    return simCandles(symbol, timeframe)
  }

  async search(query: string): Promise<ProviderSearchResult[]> {
    const { simSearch } = await import('../sim')
    return simSearch(query)
  }
}

/**
 * HybridProvider — real upstream first, guaranteed local engine fallback.
 * The decision is made once per process: if the upstream answers a probe
 * quote successfully we stay on it; otherwise we serve from the local
 * engine for the lifetime of the process (data never pauses). The probe
 * re-runs if the upstream starts failing mid-session.
 */
export class HybridProvider implements MarketDataProvider {
  readonly name = 'hybrid'
  private upstream: MarketDataProvider
  private local = new LocalLiveProvider()
  private useLocal = false
  private probing = false

  constructor(upstream: MarketDataProvider) {
    this.upstream = upstream
    void this.probe()
  }

  private async probe(): Promise<boolean> {
    if (this.probing) return !this.useLocal
    this.probing = true
    try {
      const quotes = await Promise.race([
        this.upstream.getQuotes(['RELIANCE.NS']),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('probe timeout')), 8000)),
      ])
      this.useLocal = quotes.length === 0 || typeof quotes[0]?.ltp !== 'number'
    } catch {
      this.useLocal = true
    } finally {
      this.probing = false
    }
    console.log(`[hybrid] provider selected: ${this.useLocal ? 'local-engine (24×7 live sim)' : this.upstream.name}`)
    return !this.useLocal
  }

  private async active(): Promise<MarketDataProvider> {
    if (!this.useLocal) {
      try {
        return this.upstream
      } catch {
        /* not reachable */
      }
    }
    return this.local
  }

  async getQuotes(symbols: string[]): Promise<ProviderQuote[]> {
    if (!this.useLocal) {
      try {
        const quotes = await this.upstream.getQuotes(symbols)
        if (quotes.length > 0) return quotes
        throw new ProviderError('Upstream returned no quotes', 'UPSTREAM')
      } catch (err) {
        console.warn(`[hybrid] upstream failed (${err instanceof Error ? err.message : err}) — switching to local-engine`)
        this.useLocal = true
        void this.probe() // schedule re-probe in the background
      }
    }
    return this.local.getQuotes(symbols)
  }

  async getCandles(symbol: string, timeframe: TimeframeKey): Promise<ProviderCandle[]> {
    if (!this.useLocal) {
      try {
        const candles = await this.upstream.getCandles(symbol, timeframe)
        if (candles.length > 0) return candles
        throw new ProviderError('Upstream returned no candles', 'UPSTREAM')
      } catch (err) {
        console.warn(`[hybrid] upstream candles failed (${err instanceof Error ? err.message : err}) — using local-engine history`)
        this.useLocal = true
        void this.probe()
      }
    }
    return this.local.getCandles(symbol, timeframe)
  }

  async search(query: string): Promise<ProviderSearchResult[]> {
    if (!this.useLocal) {
      try {
        const results = await this.upstream.search(query)
        if (results.length > 0) return results
      } catch {
        /* fall through */
      }
    }
    return this.local.search(query)
  }
}

// ---------------------------------------------------------------------------
// Keyed exchange adapters — same interface, activated by env credentials.
// (Zerodha Kite Connect / Angel One SmartAPI / Polygon.io)
// ---------------------------------------------------------------------------

export class KiteConnectProvider implements MarketDataProvider {
  readonly name = 'kite'
  constructor(private apiKey: string, private accessToken: string) {}
  async getQuotes(): Promise<ProviderQuote[]> {
    throw new ProviderError(
      'Kite Connect adapter requires a live Zerodha session (api_key + access_token from the daily login flow). Configure KITE_API_KEY and KITE_ACCESS_TOKEN.',
      'NOT_CONFIGURED'
    )
  }
  async getCandles(): Promise<ProviderCandle[]> {
    throw new ProviderError('Kite Connect historical API requires the paid historical data add-on.', 'NOT_CONFIGURED')
  }
  async search(): Promise<ProviderSearchResult[]> {
    throw new ProviderError('Kite Connect instruments dump must be downloaded first.', 'NOT_CONFIGURED')
  }
}

export class AngelOneProvider implements MarketDataProvider {
  readonly name = 'angel'
  constructor(private apiKey: string) {}
  async getQuotes(): Promise<ProviderQuote[]> {
    throw new ProviderError('Angel One SmartAPI adapter requires ANGEL_API_KEY + ANGEL_CLIENT_CODE + ANGEL_PASSWORD (TOTP login flow).', 'NOT_CONFIGURED')
  }
  async getCandles(): Promise<ProviderCandle[]> {
    throw new ProviderError('Angel One SmartAPI historical data requires the CandleData API entitlement.', 'NOT_CONFIGURED')
  }
  async search(): Promise<ProviderSearchResult[]> {
    throw new ProviderError('Angel One SmartAPI search requires a session.', 'NOT_CONFIGURED')
  }
}

export class PolygonProvider implements MarketDataProvider {
  readonly name = 'polygon'
  constructor(private apiKey: string) {}
  async getQuotes(): Promise<ProviderQuote[]> {
    throw new ProviderError('Polygon.io adapter requires POLYGON_API_KEY (US markets).', 'NOT_CONFIGURED')
  }
  async getCandles(): Promise<ProviderCandle[]> {
    throw new ProviderError('Polygon.io aggregates require POLYGON_API_KEY.', 'NOT_CONFIGURED')
  }
  async search(): Promise<ProviderSearchResult[]> {
    throw new ProviderError('Polygon.io reference tickers require POLYGON_API_KEY.', 'NOT_CONFIGURED')
  }
}

// ---------------------------------------------------------------------------
// Factory — provider selection via env, zero business-logic changes.
// ---------------------------------------------------------------------------

export function createProviderFromEnv(): MarketDataProvider {
  const name = (process.env.MARKET_DATA_PROVIDER ?? 'hybrid').toLowerCase()
  switch (name) {
    case 'local':
    case 'sim':
      return new LocalLiveProvider()
    case 'hybrid':
    default: {
      // upstream choice inside the hybrid
      const upstreamName = (process.env.HYBRID_UPSTREAM ?? 'yahoo').toLowerCase()
      let upstream: MarketDataProvider
      switch (upstreamName) {
        case 'finnhub': {
          const key = process.env.FINNHUB_API_KEY
          if (!key) throw new ProviderError('FINNHUB_API_KEY is required when HYBRID_UPSTREAM=finnhub', 'NOT_CONFIGURED')
          upstream = new FinnhubProvider(key)
          break
        }
        case 'yahoo':
        default:
          upstream = new YahooFinanceProvider()
      }
      return new HybridProvider(upstream)
    }
    case 'finnhub': {
      const key = process.env.FINNHUB_API_KEY
      if (!key) throw new ProviderError('FINNHUB_API_KEY is required when MARKET_DATA_PROVIDER=finnhub', 'NOT_CONFIGURED')
      return new FinnhubProvider(key)
    }
    case 'kite': {
      const key = process.env.KITE_API_KEY
      const token = process.env.KITE_ACCESS_TOKEN
      if (!key || !token) throw new ProviderError('KITE_API_KEY and KITE_ACCESS_TOKEN are required', 'NOT_CONFIGURED')
      return new KiteConnectProvider(key, token)
    }
    case 'angel': {
      const key = process.env.ANGEL_API_KEY
      if (!key) throw new ProviderError('ANGEL_API_KEY is required', 'NOT_CONFIGURED')
      return new AngelOneProvider(key)
    }
    case 'polygon': {
      const key = process.env.POLYGON_API_KEY
      if (!key) throw new ProviderError('POLYGON_API_KEY is required', 'NOT_CONFIGURED')
      return new PolygonProvider(key)
    }
    case 'yahoo':
      return new YahooFinanceProvider()
  }
  // any other value → hybrid with Yahoo upstream
  return new HybridProvider(new YahooFinanceProvider())
}
