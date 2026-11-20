import { NextRequest } from 'next/server'
import { ok } from '@/lib/server/api-helpers'
import { getMarketNews } from '@/lib/server/news'
import { marketNews } from '@shared/sim'

/**
 * GET /api/market/news — real-time headlines.
 * Primary: the live news room — Finnhub Market News API + Google News RSS,
 *   auto-fetched every 60 minutes by the server scheduler, enriched
 *   (category / sentiment / symbol tags / summaries) and served from
 *   Supabase Postgres with `meta` (updatedAt, autoFetchMs, providers).
 * Fallback: the deterministic local newsroom — never empty, offline-safe.
 */
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const limit = Math.min(80, Number(new URL(req.url).searchParams.get('limit') ?? 20))
  try {
    const { news, meta } = await getMarketNews(limit)
    if (news.length >= 5) return ok({ news, source: 'live', meta })
  } catch {
    /* fall through to the always-available newsroom */
  }
  const local = marketNews(Date.now(), limit).map(n => ({
    id: n.id,
    headline: n.headline,
    summary: n.summary,
    source: n.source,
    url: '#/news',
    publishedAt: new Date(n.publishedAt).toISOString(),
    category: n.category,
    sentiment: n.sentiment,
    symbols: n.symbols,
    imageUrl: null,
    provider: 'newsroom',
  }))
  return ok({ news: local, source: 'newsroom', meta: null })
}
