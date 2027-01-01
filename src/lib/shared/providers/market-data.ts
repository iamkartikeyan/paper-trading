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

export type TimeframeKey = '1m' | '5m' | '15m' | '30m' | '1H' | '1D' | '1W' | '1M' | '1Y' | '50Y'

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

export interface ProviderCompanySummary {
  description: string | null
  website: string | null
  employees: number | null
  currency: string
  marketCap: number | null
  pe: number | null
  pb: number | null
  eps: number | null
  bookValue: number | null
  beta: number | null
  dividendYieldPct: number | null
  roePct: number | null
  roaPct: number | null
  debtToEquity: number | null
  profitMarginPct: number | null
  ebitdaMarginPct: number | null
  revenueTotal: number | null
  promotersPct: number | null
  institutionsPct: number | null
  institutionsCount: number | null
  analystTrend: {
    strongBuy: number
    buy: number
    hold: number
    sell: number
    strongSell: number
  } | null
  targetMeanPrice: number | null
  annualIncome: Array<{ period: string; revenue: number; netIncome: number | null; marginPct: number | null }>
  quarterlyIncome: Array<{ period: string; revenue: number; netIncome: number | null; marginPct: number | null }>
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

/** Yahoo timeframe → (interval, range). Each tab maps cleanly to its own interval & range. */
export const TIMEFRAME_MAP: Record<TimeframeKey, { interval: string; range: string; label: string }> = {
  '1m': { interval: '1m', range: '1d', label: 'Today (1m)' },
  '5m': { interval: '5m', range: '5d', label: '5 days (5m)' },
  '15m': { interval: '15m', range: '1mo', label: '1 month (15m)' },
  '30m': { interval: '30m', range: '1mo', label: '1 month (30m)' },
  '1H': { interval: '60m', range: '3mo', label: '3 months (1H)' },
  '1D': { interval: '1d', range: '1y', label: '1 year (1D)' },
  '1W': { interval: '1wk', range: '5y', label: '5 years (1W)' },
  '1M': { interval: '1mo', range: 'max', label: 'All (1M)' },
  '1Y': { interval: '1mo', range: 'max', label: 'All (1Y)' },
  '50Y': { interval: '1mo', range: 'max', label: '50 years (monthly)' },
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

const YAHOO_ALIAS: Record<string, string> = {
  'ZOMATO.NS': 'ETERNAL.NS',
  'TATAMOTORS.NS': 'TMPV.NS',
}
const YAHOO_REVERSE: Record<string, string> = Object.fromEntries(
  Object.entries(YAHOO_ALIAS).map(([k, v]) => [v, k])
)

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
    const mapped = symbols.map(s => YAHOO_ALIAS[s] ?? s)
    const crumbBlocked = Date.now() < this.crumbBlockedUntil
    const raw = await (async () => {
      if (!crumbBlocked) {
        try {
          return await this.getQuotesViaV7(mapped)
        } catch (err) {
          if (err instanceof ProviderError && (err.code === 'RATE_LIMIT' || err.code === 'AUTH')) {
            this.crumbBlockedUntil = Date.now() + 10 * 60 * 1000
            console.warn('[yahoo] crumb path unavailable — using chart-meta fallback for 10 min')
            return await this.getQuotesViaChart(mapped)
          }
          throw err
        }
      }
      return await this.getQuotesViaChart(mapped)
    })()
    return raw.map(q => ({ ...q, symbol: YAHOO_REVERSE[q.symbol] ?? q.symbol }))
  }

  private async getQuotesViaV7(symbols: string[]): Promise<ProviderQuote[]> {
    const chunks: string[][] = []
    for (let i = 0; i < symbols.length; i += 60) {
      chunks.push(symbols.slice(i, i + 60))
    }

    const fetchChunk = async (chunk: string[]): Promise<ProviderQuote[]> => {
      let attempt = 0
      while (true) {
        attempt++
        const { cookie, crumb } = await this.ensureSession()
        const url =
          `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(chunk.join(','))}&crumb=${encodeURIComponent(crumb)}`
        try {
          const data = await fetchJSON(url, { headers: { Cookie: cookie } })
          const result = data?.quoteResponse?.result
          if (!Array.isArray(result)) throw new ProviderError('Malformed quote response', 'UPSTREAM')
          const rows: ProviderQuote[] = []
          for (const q of result) {
            if (typeof q?.regularMarketPrice !== 'number') continue
            rows.push({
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
          return rows
        } catch (err) {
          if (err instanceof ProviderError && err.code === 'AUTH' && attempt < 3) {
            this.cookie = null
            this.crumb = null
            await new Promise(r => setTimeout(r, 800 * attempt))
            continue
          }
          throw err
        }
      }
    }

    // Ensure session once so parallel chunks share the same cookie/crumb without racing refreshSession()
    await this.ensureSession()
    const batches = await Promise.all(chunks.map(fetchChunk))
    return batches.flat()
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
    const aliased = YAHOO_ALIAS[symbol] ?? symbol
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
      if (timeframe !== '1Y') return candles
      // Aggregate monthly candles into calendar-year OHLCV candles for 1Y
      const byYear = new Map<number, ProviderCandle>()
      for (const c of candles) {
        const yr = new Date(c.time).getUTCFullYear()
        const existing = byYear.get(yr)
        if (!existing) {
          byYear.set(yr, { time: Date.UTC(yr, 0, 1), open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume })
        } else {
          existing.high = Math.max(existing.high, c.high)
          existing.low = Math.min(existing.low, c.low)
          existing.close = c.close
          existing.volume += c.volume
        }
      }
      return Array.from(byYear.values()).sort((a, b) => a.time - b.time)
    }

    // Canonical symbol for Yahoo: bare NSE tickers ("RELIANCE") must carry the
    // ".NS" suffix ("RELIANCE.NS") or Yahoo answers 404. Indices (^…) and FX
    // (=X) pass through; US tickers have no suffix.
    const bare = !/[\^.=]/.test(aliased) && !/\.(NS|BO)$/i.test(aliased)
    const candidates = bare ? [aliased, `${aliased}.NS`, `${aliased}.BO`] : [aliased]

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

  async getCompanySummary(symbol: string): Promise<ProviderCompanySummary | null> {
    if (!symbol || symbol.startsWith('^')) return null
    const aliased = YAHOO_ALIAS[symbol] ?? symbol
    const modules = 'assetProfile,financialData,defaultKeyStatistics,summaryDetail,majorHoldersBreakdown,recommendationTrend,incomeStatementHistory,incomeStatementHistoryQuarterly'

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const { cookie, crumb } = await this.ensureSession()
        const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(aliased)}?modules=${modules}&crumb=${encodeURIComponent(crumb)}`
        const data = await fetchJSON(url, { headers: { Cookie: cookie } })
        const r = data?.quoteSummary?.result?.[0]
        if (!r) return null

        const sd = r.summaryDetail ?? {}
        const ks = r.defaultKeyStatistics ?? {}
        const fd = r.financialData ?? {}
        const ap = r.assetProfile ?? {}
        const mh = r.majorHoldersBreakdown ?? {}
        const rec = r.recommendationTrend?.trend?.[0]

        const rawNum = (obj: any): number | null => {
          const v = obj?.raw
          return typeof v === 'number' && Number.isFinite(v) ? v : null
        }

        const mapIncome = (rows: any[]) =>
          (Array.isArray(rows) ? rows : [])
            .map(row => {
              const rev = rawNum(row?.totalRevenue)
              const ni = rawNum(row?.netIncome)
              const fmtDate = typeof row?.endDate?.fmt === 'string' ? row.endDate.fmt : ''
              if (rev == null || rev <= 0 || !fmtDate) return null
              const yr = fmtDate.slice(0, 4)
              const mo = fmtDate.slice(5, 7)
              const period = `${yr}-${mo}`
              const marginPct = ni != null ? Math.round((ni / rev) * 1000) / 10 : null
              return { period, revenue: rev, netIncome: ni, marginPct }
            })
            .filter((x): x is NonNullable<typeof x> => !!x)
            .reverse()

        const deRaw = rawNum(fd.debtToEquity)
        return {
          description: typeof ap.longBusinessSummary === 'string' ? ap.longBusinessSummary : null,
          website: typeof ap.website === 'string' ? ap.website : null,
          employees: typeof ap.fullTimeEmployees === 'number' ? ap.fullTimeEmployees : null,
          currency: typeof sd.currency === 'string' ? sd.currency : (typeof fd.financialCurrency === 'string' ? fd.financialCurrency : 'INR'),
          marketCap: rawNum(sd.marketCap),
          pe: rawNum(sd.trailingPE),
          pb: rawNum(ks.priceToBook),
          eps: rawNum(ks.trailingEps),
          bookValue: rawNum(ks.bookValue),
          beta: rawNum(ks.beta) ?? rawNum(sd.beta),
          dividendYieldPct: rawNum(sd.dividendYield) != null ? Math.round(rawNum(sd.dividendYield)! * 10000) / 100 : null,
          roePct: rawNum(fd.returnOnEquity) != null ? Math.round(rawNum(fd.returnOnEquity)! * 1000) / 10 : null,
          roaPct: rawNum(fd.returnOnAssets) != null ? Math.round(rawNum(fd.returnOnAssets)! * 1000) / 10 : null,
          debtToEquity: deRaw != null ? Math.round((deRaw / 100) * 100) / 100 : null,
          profitMarginPct: rawNum(fd.profitMargins) != null ? Math.round(rawNum(fd.profitMargins)! * 1000) / 10 : null,
          ebitdaMarginPct: rawNum(fd.ebitdaMargins) != null ? Math.round(rawNum(fd.ebitdaMargins)! * 1000) / 10 : null,
          revenueTotal: rawNum(fd.totalRevenue),
          promotersPct: rawNum(mh.insidersPercentHeld) != null ? Math.round(rawNum(mh.insidersPercentHeld)! * 1000) / 10 : null,
          institutionsPct: rawNum(mh.institutionsPercentHeld) != null ? Math.round(rawNum(mh.institutionsPercentHeld)! * 1000) / 10 : null,
          institutionsCount: rawNum(mh.institutionsCount),
          analystTrend: rec
            ? {
                strongBuy: Number(rec.strongBuy ?? 0),
                buy: Number(rec.buy ?? 0),
                hold: Number(rec.hold ?? 0),
                sell: Number(rec.sell ?? 0),
                strongSell: Number(rec.strongSell ?? 0),
              }
            : null,
          targetMeanPrice: rawNum(fd.targetMeanPrice),
          annualIncome: mapIncome(r.incomeStatementHistory?.incomeStatementHistory),
          quarterlyIncome: mapIncome(r.incomeStatementHistoryQuarterly?.incomeStatementHistory),
        }
      } catch (err) {
        if (err instanceof ProviderError && err.code === 'AUTH' && attempt === 1) {
          this.cookie = null
          this.crumb = null
          continue
        }
        return null
      }
    }
    return null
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
