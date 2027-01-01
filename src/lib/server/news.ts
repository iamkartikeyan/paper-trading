/**
 * News room — real headlines, A to Z.
 *
 * Sources (auto-fetched, deduped, enriched, persisted in Supabase Postgres):
 *   1. Finnhub Market News API (keyed — global markets, real summaries + images)
 *   2. Google News RSS ×2 feeds (India market + economy, real Indian headlines)
 *
 * Enrichment for every item: category (Markets/Companies/Economy/…),
 * sentiment (POSITIVE/NEGATIVE/NEUTRAL) and symbol tagging against the
 * NSE universe + indices — so live news powers the same rich UI the
 * simulated newsroom had (chips, sentiment pills, jump-to-stock).
 *
 * Scheduler: armed at server boot AND on first news request — refreshes
 * automatically every 60 minutes, prunes items older than 10 days, and
 * always serves from the DB (never a blocking provider call once warmed).
 */
import { db } from '@/lib/db'
import { NSE_COMPANIES } from '@shared/instruments-data'

export const NEWS_AUTO_FETCH_MS = 60 * 60 * 1000 // hourly
const PRUNE_AFTER_MS = 10 * 86_400_000 // 10 days
const MAX_PER_SOURCE = 60

export type NewsSentiment = 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL'

export interface LiveNewsItem {
  id: string
  headline: string
  source: string
  url: string
  publishedAt: string
  category: string
  sentiment: NewsSentiment
  summary: string
  symbols: string[]
  imageUrl?: string | null
  provider: 'finnhub' | 'gnews' | 'newsroom'
}

export interface NewsMeta {
  updatedAt: string
  autoFetchMs: number
  totalStored: number
  providers: { finnhub: number; gnews: number }
  lastRefresh: { ok: boolean; finnhub: number; gnews: number; at: string }
}

interface RawItem {
  headline: string
  source: string
  url: string
  publishedAt: number
  summary?: string
  image?: string
  provider: 'finnhub' | 'gnews'
}

export interface RefreshResult {
  ok: boolean
  inserted: number
  finnhub: number
  gnews: number
  at: string
  error?: string
}

// ---------------------------------------------------------------------------
// Fetchers
// ---------------------------------------------------------------------------

async function fetchFinnhubNews(): Promise<RawItem[]> {
  const token = process.env.FINNHUB_API_KEY
  if (!token) throw new Error('FINNHUB_API_KEY not configured')
  const res = await fetch(`https://finnhub.io/api/v1/news?category=general&token=${token}`, {
    headers: { 'User-Agent': 'TradeSimPro/1.0' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`finnhub news HTTP ${res.status}`)
  const raw = (await res.json()) as Array<Record<string, unknown>>
  const out: RawItem[] = []
  for (const x of raw) {
    const headline = typeof x.headline === 'string' ? x.headline.trim() : ''
    const url = typeof x.url === 'string' ? x.url : ''
    if (!headline || !url || !/^https?:\/\//.test(url)) continue
    const dt = Number(x.datetime) || 0
    out.push({
      headline,
      source: (typeof x.source === 'string' && x.source) || 'Finnhub',
      url,
      publishedAt: dt > 0 ? dt * 1000 : Date.now(),
      summary: typeof x.summary === 'string' && x.summary.trim() && x.summary.trim() !== headline ? x.summary.trim() : undefined,
      image: typeof x.image === 'string' && /^https?:\/\//.test(x.image) ? x.image : undefined,
      provider: 'finnhub',
    })
  }
  return out.slice(0, MAX_PER_SOURCE)
}

const RSS_FEEDS = [
  'https://news.google.com/rss/search?q=nifty+OR+sensex+OR+NSE+stock+market+when:2d&hl=en-IN&gl=IN&ceid=IN:en',
  'https://news.google.com/rss/search?q=indian+stocks+OR+quarterly+results+OR+RBI+OR+rupee+when:2d&hl=en-IN&gl=IN&ceid=IN:en',
]

async function fetchGoogleNewsFeed(feedUrl: string): Promise<RawItem[]> {
  const res = await fetch(feedUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`google news rss HTTP ${res.status}`)
  const xml = await res.text()
  const items: RawItem[] = []
  for (const block of xml.split('<item>').slice(1)) {
    const title = match(block, '<title>(.*?)</title>')
    const link = match(block, '<link>(.*?)</link>')
    const pub = match(block, '<pubDate>(.*?)</pubDate>')
    const source = match(block, '<source[^>]*>(.*?)</source>')
    if (!title || !link) continue
    // Google News titles end with " - Publisher"
    const m = title.match(/^(.*) - ([^-]+)$/)
    const publishedAt = pub ? new Date(decodeXml(pub)).getTime() : Date.now()
    if (!Number.isFinite(publishedAt)) continue
    items.push({
      headline: decodeXml(m ? m[1] : title),
      source: source ? decodeXml(source) : m ? m[2].trim() : 'Google News',
      url: decodeXml(link),
      publishedAt,
      provider: 'gnews',
    })
  }
  return items
}

async function fetchGoogleNews(): Promise<RawItem[]> {
  const settled = await Promise.allSettled(RSS_FEEDS.map(f => fetchGoogleNewsFeed(f)))
  const out: RawItem[] = []
  for (const s of settled) if (s.status === 'fulfilled') out.push(...s.value)
  return out
}

function match(block: string, re: string): string | null {
  const m = block.match(new RegExp(re, 's'))
  return m ? m[1].trim() : null
}

function decodeXml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
}

// ---------------------------------------------------------------------------
// Enrichment — category, sentiment, symbol tagging
// ---------------------------------------------------------------------------

const CATEGORY_RULES: Array<[string, RegExp]> = [
  ['Economy', /\b(rbi|repo|inflation|cpi|wpi|iip|gdp|fiscal|gst|budget|monetary policy|interest rate|fed(eral reserve)?|ecb|imf|world bank|pmi|trade deficit|forex reserves|current account|unemployment|policymakers|rate cut|rate hike)\b/i],
  ['Currency', /\b(rupee|dollar index|dxy|usdinr|yuan|yen|euro\b|exchange rate|currency)\b/i],
  ['Commodities', /\b(gold|silver|crude|brent|wti|opec|copper|zinc|alumini?um|nickel|coal|natural gas|wheat|platinum|palladium|bullion)\b/i],
  ['Derivatives', /\b(vix|f&o|futures|options|expiry|open interest|call writing|put writing|derivatives|rollover|premium|strike)\b/i],
  ['Institutional', /\b(fii|dii|fpi|institutional|mutual fund|block deal|bulk deal|aum|sip flows|pom)\b/i],
  ['Companies', /\b(results|quarterly|q[1-4]\b|earnings|profit|revenue|net loss|ipo|buyback|dividend|merger|acquisition|stake|board|ceo|cfo|resign|guidance|order win|order book|capex|downgrade|upgrade|target price|brokerage|rating|stake sale|rights issue|bonus issue|demerger|plant|factory|expansion|launches|partners?\b with|signs?\b|approval|recall|insolvency)\b/i],
  ['Markets', /\b(nifty|sensex|stock market|shares?|equities|benchmark|bse|nse|index|midcap|smallcap|dalal street|wall street|s&p|dow|nasdaq|trading (higher|lower|flat)|market (rally|crash|fall|rise)|weekly|monthly (gain|loss))\b/i],
  ['Global', /\b(china|us\b|usa|u\.s\.|trump|tariff|geopolit|global|world bank|asia|europe|japan|uk\b|middle east|oil prices|recession|trade war)\b/i],
]

function classifyCategory(headline: string): string {
  for (const [cat, re] of CATEGORY_RULES) if (re.test(headline)) return cat
  return 'Markets'
}

const POSITIVE_RE = /\b(rise|rises|rising|soar|soars|soaring|gain|gains|jump|jumps|climb|climbs|surge|surges|surged|record high|fresh high|multi-year high|all-time|best|upgrade|upgraded|outperform|overweight|buy rating|beats|beat estimates|rally|rallies|strong|growth|boost|boosts|profit rises|profit jumps|wins?|approved|approve|expansion|bullish|higher|morgan stanley|recovery|recovers|rebound|rebounds|upbeat|robust|expand|expands|milestone|inflow|inflows)\b/i
const NEGATIVE_RE = /\b(fall|falls|falling|drop|drops|slip|slips|decline|declines|plunge|plunges|crash|crashes|tumble|tumbles|slump|slumps|dip|dips|loss|loses|weak|weakness|cut|cuts|downgrade|downgraded|sell|underperform|misses|miss estimates|deficit|layoff|layoffs|warning|warns|probe|fine[d]?\b|penalty|fraud|default|resign|steps down|lower|bearish|selloff|sell-off|recession|crisis|probe|scrutiny|storm|risk|fears?|concerns?|drop in|shrink|shrinks|contraction|outflow|outflows)\b/i

function classifySentiment(headline: string): NewsSentiment {
  if (POSITIVE_RE.test(headline)) return 'POSITIVE'
  if (NEGATIVE_RE.test(headline)) return 'NEGATIVE'
  return 'NEUTRAL'
}

interface Tagger {
  re: RegExp
  symbol: string
}
let TAGGERS: Tagger[] | null = null

function getTaggers(): Tagger[] {
  if (TAGGERS) return TAGGERS
  const entries: Array<{ token: string; symbol: string }> = []
  // company full names from the universe (strip legal suffixes headlines omit)
  for (const c of NSE_COMPANIES) {
    const base = c.name
      .toLowerCase()
      .split(/[,(]/)[0]
      .replace(/\s+(ltd|limited|co|corp|company|industries|group)$/i, '')
      .trim()
    if (base.length >= 4) entries.push({ token: base, symbol: c.symbol })
  }
  // well-known short forms headlines actually use (symbols carry the .NS suffix)
  const ALIASES: Array<[RegExp, string]> = [
    [/\bReliance\b|\bRIL\b/i, 'RELIANCE.NS'],
    [/\bsbi\b/i, 'SBIN.NS'],
    [/\bl\s*&\s*t\b|\blarsen\b/i, 'LT.NS'],
    [/\bhul\b/i, 'HINDUNILVR.NS'],
    [/\bitc\b/i, 'ITC.NS'],
    [/\btcs\b/i, 'TCS.NS'],
    [/\bzomato\b|\beternal\b/i, 'ZOMATO.NS'],
    [/\btata motors\b/i, 'TATAMOTORS.NS'],
    [/\bbajaj auto\b/i, 'BAJAJ-AUTO.NS'],
    [/\bm\s*&\s*m\b|mahindra & mahindra/i, 'M&M.NS'],
    [/\bnifty\b/i, '^NSEI'],
    [/\bsensex\b/i, '^BSESN'],
    [/\bbank nifty\b/i, '^NSEI'],
  ]
  const seen = new Set<string>()
  const build = (token: string, symbol: string) => {
    const key = `${token}|${symbol}`
    if (seen.has(key) || token.length < 3) return
    seen.add(key)
    TAGGERS!.push({ re: new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), symbol })
  }
  TAGGERS = []
  for (const e of entries) build(e.token, e.symbol)
  for (const [re, sym] of ALIASES) TAGGERS.push({ re, symbol: sym })
  return TAGGERS
}

function tagSymbols(headline: string): string[] {
  const out: string[] = []
  for (const t of getTaggers()) {
    if (t.re.test(headline) && !out.includes(t.symbol)) out.push(t.symbol)
    if (out.length >= 4) break
  }
  return out
}

function toLiveItem(x: RawItem): Omit<LiveNewsItem, 'id'> {
  const symbols = tagSymbols(x.headline)
  return {
    headline: x.headline,
    source: x.source,
    url: x.url,
    publishedAt: new Date(x.publishedAt).toISOString(),
    category: classifyCategory(x.headline),
    sentiment: classifySentiment(x.headline),
    summary: x.summary ?? `${x.source} · full story at the publisher's site`,
    symbols,
    imageUrl: x.image ?? null,
    provider: x.provider,
  }
}

// ---------------------------------------------------------------------------
// Refresh (fetch → enrich → dedupe upsert → prune)
// ---------------------------------------------------------------------------

let lastRefresh: RefreshResult = { ok: false, inserted: 0, finnhub: 0, gnews: 0, at: new Date(0).toISOString(), error: 'never run' }

export function getLastRefresh(): RefreshResult {
  return lastRefresh
}

async function doRefresh(): Promise<RefreshResult> {
  const results = await Promise.allSettled([fetchFinnhubNews(), fetchGoogleNews()])
  const finnhub = results[0].status === 'fulfilled' ? results[0].value : []
  const gnews = results[1].status === 'fulfilled' ? results[1].value : []
  const errors = results.filter(r => r.status === 'rejected').map(r => (r as PromiseRejectedResult).reason?.message ?? 'failed')
  if (finnhub.length === 0 && gnews.length === 0) {
    lastRefresh = { ok: false, inserted: 0, finnhub: 0, gnews: 0, at: new Date().toISOString(), error: errors.join('; ') || 'no items' }
    return lastRefresh
  }

  // enrich + dedupe within the batch itself
  const seenUrl = new Set<string>()
  const enriched = [...finnhub, ...gnews]
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .filter(x => {
      if (seenUrl.has(x.url)) return false
      seenUrl.add(x.url)
      return true
    })
    .map(toLiveItem)

  const existing = new Set((await db.newsCache.findMany({ select: { url: true } })).map(r => r.url))
  let inserted = 0
  const now = new Date()
  for (let i = 0; i < enriched.length; i += 40) {
    await db.$transaction(
      enriched.slice(i, i + 40).map(item =>
        db.newsCache.upsert({
          where: { url: item.url },
          create: {
            headline: item.headline,
            source: item.source,
            url: item.url,
            symbol: item.symbols[0] ?? null,
            category: item.category,
            sentiment: item.sentiment,
            summary: item.summary,
            symbols: JSON.stringify(item.symbols),
            imageUrl: item.imageUrl,
            provider: item.provider,
            publishedAt: new Date(item.publishedAt),
            fetchedAt: now,
          },
          update: { fetchedAt: now },
        })
      )
    )
  }
  inserted = enriched.filter(e => !existing.has(e.url)).length

  // prune old stories so the table stays lean
  await db.newsCache.deleteMany({ where: { publishedAt: { lt: new Date(Date.now() - PRUNE_AFTER_MS) } } }).catch(() => {})

  lastRefresh = { ok: true, inserted, finnhub: finnhub.length, gnews: gnews.length, at: now.toISOString() }
  console.log(`[news] refresh ok — ${inserted} new headlines (finnhub ${finnhub.length}, gnews ${gnews.length})`)
  return lastRefresh
}

const REFRESH_KEY = Symbol.for('tradesim.newsRefresh')
function refreshNews(): Promise<RefreshResult> {
  const g = globalThis as unknown as Record<symbol, Promise<RefreshResult> | undefined>
  if (!g[REFRESH_KEY]) {
    g[REFRESH_KEY] = doRefresh()
      .catch(err => {
        lastRefresh = { ok: false, inserted: 0, finnhub: 0, gnews: 0, at: new Date().toISOString(), error: err instanceof Error ? err.message : String(err) }
        console.warn('[news] refresh failed:', err instanceof Error ? err.message : err)
        return lastRefresh
      })
      .finally(() => {
        ;(globalThis as unknown as Record<symbol, Promise<RefreshResult> | undefined>)[REFRESH_KEY] = undefined
      })
  }
  return g[REFRESH_KEY]
}

// ---------------------------------------------------------------------------
// Scheduler — hourly auto-fetch, armed at boot and on first news request
// ---------------------------------------------------------------------------

const SCHEDULER_KEY = Symbol.for('tradesim.newsScheduler')

export function ensureNewsScheduler(): void {
  const g = globalThis as unknown as Record<symbol, boolean | undefined>
  if (g[SCHEDULER_KEY]) return
  g[SCHEDULER_KEY] = true
  const run = () => void refreshNews()
  // initial fetch shortly after boot, then every hour — exactly as requested
  setTimeout(run, 15_000)
  const timer = setInterval(run, NEWS_AUTO_FETCH_MS)
  if (typeof timer.unref === 'function') timer.unref()
  console.log('[news] scheduler armed — real headlines auto-fetch every 60 minutes')
}

// ---------------------------------------------------------------------------
// Serving
// ---------------------------------------------------------------------------

function mapRow(r: { id: string; headline: string; source: string; url: string; category: string | null; sentiment: string | null; summary: string | null; symbols: string; imageUrl: string | null; provider: string; publishedAt: Date }): LiveNewsItem {
  let symbols: string[] = []
  try {
    symbols = JSON.parse(r.symbols)
  } catch {
    /* legacy rows */
  }
  return {
    id: r.id,
    headline: r.headline,
    source: r.source,
    url: r.url,
    publishedAt: r.publishedAt.toISOString(),
    category: r.category ?? 'Markets',
    sentiment: (r.sentiment as NewsSentiment) ?? 'NEUTRAL',
    summary: r.summary ?? '',
    symbols,
    imageUrl: r.imageUrl,
    provider: (r.provider as LiveNewsItem['provider']) ?? 'gnews',
  }
}

const STOP_WORDS = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'amid', 'over', 'after', 'behind', 'among', 'says', 'here', 'why', 'what', 'how', 'are', 'was', 'key', 'top'])

function headlineTokens(headline: string): Set<string> {
  const words = headline
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !STOP_WORDS.has(w))
  return new Set(words)
}

function isNearDuplicate(a: Set<string>, b: Set<string>): boolean {
  if (a.size === 0 || b.size === 0) return false
  let overlap = 0
  for (const w of a) if (b.has(w)) overlap++
  return overlap / Math.min(a.size, b.size) >= 0.45
}

export async function getMarketNews(limit = 20): Promise<{ news: LiveNewsItem[]; meta: NewsMeta }> {
  ensureNewsScheduler() // belt & braces: always armed once news is served

  const fetchTake = Math.min(200, Math.max(limit * 4, 40))
  let rows = await db.newsCache.findMany({ orderBy: { publishedAt: 'desc' }, take: fetchTake })
  if (rows.length === 0) {
    // cold start (fresh deploy): fetch once synchronously so the UI is never empty
    await refreshNews()
    rows = await db.newsCache.findMany({ orderBy: { publishedAt: 'desc' }, take: fetchTake })
    if (rows.length === 0) throw new Error('news sources unavailable')
  }

  // Deduplicate near-identical stories from multiple syndicates (e.g. 4 portals covering the same headline)
  const kept: typeof rows = []
  const keptTokens: Array<Set<string>> = []
  for (const r of rows) {
    const tokens = headlineTokens(r.headline)
    if (keptTokens.some(prev => isNearDuplicate(prev, tokens))) continue
    kept.push(r)
    keptTokens.push(tokens)
    if (kept.length >= limit) break
  }

  const [totalStored, fhCount, gnCount] = await Promise.all([
    db.newsCache.count(),
    db.newsCache.count({ where: { provider: 'finnhub' } }),
    db.newsCache.count({ where: { provider: 'gnews' } }),
  ])
  const updatedAt = kept[0]?.publishedAt ?? new Date()
  const fetchedMax = await db.newsCache.findFirst({ orderBy: { fetchedAt: 'desc' }, select: { fetchedAt: true } })
  return {
    news: kept.map(mapRow),
    meta: {
      updatedAt: (fetchedMax?.fetchedAt ?? updatedAt).toISOString(),
      autoFetchMs: NEWS_AUTO_FETCH_MS,
      totalStored,
      providers: { finnhub: fhCount, gnews: gnCount },
      lastRefresh,
    },
  }
}

/** Real news tagged to a symbol first; deterministic newsroom tops up the rest. */
export async function getNewsForSymbol(symbol: string, now = Date.now(), limit = 8): Promise<LiveNewsItem[]> {
  const recent = await db.newsCache
    .findMany({ where: { publishedAt: { gte: new Date(now - PRUNE_AFTER_MS) } }, orderBy: { publishedAt: 'desc' }, take: 300 })
    .catch(() => [])
  const mine = recent.filter(r => {
    try {
      return (JSON.parse(r.symbols) as string[]).includes(symbol) || r.symbol === symbol
    } catch {
      return false
    }
  })
  const real = mine.slice(0, limit).map(mapRow)
  if (real.length >= limit) return real
  const { newsForSymbol } = await import('@shared/sim')
  const topUp = newsForSymbol(symbol, now, limit - real.length).map(n => ({
    id: n.id,
    headline: n.headline,
    source: n.source,
    url: '#/news',
    publishedAt: new Date(n.publishedAt).toISOString(),
    category: n.category,
    sentiment: n.sentiment,
    summary: n.summary,
    symbols: n.symbols,
    imageUrl: null,
    provider: 'newsroom' as const,
  }))
  return [...real, ...topUp]
}
