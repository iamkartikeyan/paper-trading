'use client'

/**
 * News & Research — REAL-TIME headlines streamed from the live news room
 * (Finnhub API + Google News RSS), auto-fetched by the server every hour.
 * Category chips, sentiment tags, publisher images, search, full story
 * dialog and one-click jump to the affected stock.
 */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { SkeletonBox, EmptyState, ChangePill } from '../atoms'
import { timeAgo } from '@/lib/format'
import { navigate } from '@/lib/hash-router'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { CompanyLogo } from '../company-logo'
import { cn } from '@/lib/utils'
import { Newspaper, Search, TrendingUp, TrendingDown, MinusCircle, Flame, RefreshCw, Zap } from 'lucide-react'

const CATS = ['All', 'Markets', 'Companies', 'Economy', 'Institutional', 'Derivatives', 'Commodities', 'Currency', 'Global']

interface NewsMeta {
  updatedAt: string
  autoFetchMs: number
  totalStored: number
  providers: { finnhub: number; gnews: number }
}

export function NewsView() {
  const [cat, setCat] = useState('All')
  const [q, setQ] = useState('')
  const [story, setStory] = useState<any | null>(null)
  const nifty = useLiveStore(s => s.quotes['^NSEI'])

  const { data, isLoading, isFetching, refetch } = useQuery<{ news: any[]; meta: NewsMeta | null }>({
    queryKey: ['news'],
    queryFn: () => api('/api/market/news?limit=80'),
    refetchInterval: 45000, // the feed auto-fetches server-side hourly; we poll lightly so new items appear instantly
  })
  const news = data?.news ?? []
  const meta = data?.meta ?? null
  const isLive = data?.source === 'live'

  const filtered = useMemo(() => {
    const n = q.trim().toLowerCase()
    return news.filter(x => (cat === 'All' || x.category === cat) && (!n || x.headline.toLowerCase().includes(n) || (x.symbols ?? []).some((s: string) => s.toLowerCase().includes(n))))
  }, [news, cat, q])

  const topStories = filtered.slice(0, 2)
  const rest = filtered.slice(2)

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
            <Newspaper className="h-6 w-6 text-primary" /> News &amp; Research
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Real-time market headlines from live news APIs — auto-fetched every hour, tagged by sentiment and stock</p>
        </div>
        <div className="flex items-center gap-2">
          {nifty && (
            <div className="flex items-center gap-2.5 rounded-xl glass px-3 py-2">
              <span className="text-xs font-bold text-muted-foreground">NIFTY 50</span>
              <span className="num text-sm font-bold">{nifty.ltp?.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
              <ChangePill change={nifty.change} changePct={nifty.changePct} />
            </div>
          )}
        </div>
      </div>

      {/* real-time feed status bar */}
      <div className="glass flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl px-4 py-2.5">
        <span className="flex items-center gap-2 text-xs font-bold">
          <span className="relative flex h-2 w-2">
            <span className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-60', isLive ? 'bg-up' : 'bg-amber-accent')} />
            <span className={cn('relative inline-flex h-2 w-2 rounded-full', isLive ? 'bg-up' : 'bg-amber-accent')} />
          </span>
          {isLive ? 'REAL-TIME DATA' : 'STANDBY FEED'}
        </span>
        {meta && (
          <>
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Zap className="h-3 w-3 text-amber-accent" /> Auto-fetch: every {Math.round(meta.autoFetchMs / 60000)} min
            </span>
            <span className="text-[11px] text-muted-foreground">Updated {timeAgo(meta.updatedAt)}</span>
            <span className="hidden items-center gap-2 text-[11px] text-muted-foreground sm:flex">
              <span className="rounded bg-primary/10 px-1.5 py-0.5 font-bold text-primary">{meta.providers.finnhub} Finnhub</span>
              <span className="rounded bg-primary/10 px-1.5 py-0.5 font-bold text-primary">{meta.providers.gnews} Google News</span>
            </span>
          </>
        )}
        <button
          onClick={() => refetch()}
          className="ml-auto flex h-7 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          aria-label="Refresh news feed"
        >
          <RefreshCw className={cn('h-3 w-3', isFetching && 'animate-spin')} />
          Refresh
        </button>
      </div>

      {/* filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search headlines or a stock symbol…" className="border-border bg-muted pl-9" />
        </div>
        <div className="nice-scroll flex max-w-full gap-1.5 overflow-x-auto">
          {CATS.map(c => (
            <button key={c} onClick={() => setCat(c)} className={cn('shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors', cat === c ? 'bg-primary/15 text-primary ring-1 ring-primary/30' : 'text-muted-foreground hover:bg-muted')}>{c}</button>
          ))}
        </div>
      </div>

      {isLoading && (
        <div className="grid gap-3 lg:grid-cols-2">
          {Array.from({ length: 8 }).map((_, i) => <SkeletonBox key={i} className="h-28 rounded-2xl" />)}
        </div>
      )}

      {!isLoading && filtered.length === 0 && <EmptyState icon="search" title="No stories match" body="Try a different keyword or category — the feed refreshes continuously through the session." />}

      {/* top stories */}
      {!isLoading && topStories.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          {topStories.map(n => <NewsCard key={n.id} n={n} featured onClick={() => setStory(n)} />)}
        </div>
      )}

      {/* rest */}
      {!isLoading && rest.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {rest.map(n => <NewsCard key={n.id} n={n} onClick={() => setStory(n)} />)}
        </div>
      )}

      {/* story dialog */}
      <Dialog open={!!story} onOpenChange={o => !o && setStory(null)}>
        <DialogContent className="border-border bg-popover/97 backdrop-blur-xl sm:max-w-lg">
          {story && (
            <>
              <DialogHeader>
                {story.imageUrl && (
                  <img
                    src={story.imageUrl}
                    alt=""
                    className="max-h-44 w-full rounded-xl object-cover"
                    onError={e => { e.currentTarget.style.display = 'none' }}
                  />
                )}
                <DialogTitle className="text-left leading-snug">{story.headline}</DialogTitle>
                <DialogDescription className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-foreground">{story.source}</span>
                  <span>· {timeAgo(story.publishedAt)}</span>
                  <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold',
                    story.sentiment === 'POSITIVE' ? 'bg-up/15 text-up' : story.sentiment === 'NEGATIVE' ? 'bg-down/15 text-down' : 'bg-muted text-muted-foreground')}>
                    {story.sentiment ?? 'NEUTRAL'}
                  </span>
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">{story.category ?? 'Markets'}</span>
                </DialogDescription>
              </DialogHeader>
              <p className="text-sm leading-relaxed text-muted-foreground">{story.summary}</p>
              {(story.symbols ?? []).length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {story.symbols.map((s: string) => (
                    <button key={s} onClick={() => { setStory(null); navigate(`/stock/${encodeURIComponent(s)}`) }}
                      className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-left transition-colors hover:bg-muted">
                      <CompanyLogo symbol={s} name={s} size={22} rounded="rounded-md" />
                      <div><p className="text-xs font-bold">{s.startsWith('^') ? s.slice(1) : s}</p><p className="text-[10px] text-muted-foreground">Open stock page →</p></div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function NewsCard({ n, onClick, featured }: { n: any; onClick: () => void; featured?: boolean }) {
  const sentiment = n.sentiment ?? 'NEUTRAL'
  return (
    <button onClick={onClick} className={cn('glass glass-hover flex gap-3 rounded-2xl p-4 text-left transition-all', featured && 'lg:p-6')}>
      {n.imageUrl && (
        <img
          src={n.imageUrl}
          alt=""
          loading="lazy"
          className={cn('shrink-0 rounded-xl object-cover', featured ? 'h-24 w-36 sm:h-28 sm:w-40' : 'hidden h-16 w-20 sm:block')}
          onError={e => { e.currentTarget.style.display = 'none' }}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className={cn('font-semibold leading-snug', featured ? 'text-base' : 'text-sm')}>{n.headline}</p>
          <span className={cn('mt-0.5 flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold',
            sentiment === 'POSITIVE' ? 'bg-up/15 text-up' : sentiment === 'NEGATIVE' ? 'bg-down/15 text-down' : 'bg-muted text-muted-foreground')}>
            {sentiment === 'POSITIVE' ? <TrendingUp className="h-3 w-3" /> : sentiment === 'NEGATIVE' ? <TrendingDown className="h-3 w-3" /> : <MinusCircle className="h-3 w-3" />}
            {sentiment}
          </span>
        </div>
        {featured && n.summary && <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{n.summary}</p>}
        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <span className="font-semibold text-foreground/80">{n.source}</span>
          <span>· {timeAgo(n.publishedAt)}</span>
          {(n.category ?? 'Markets') === 'Companies' && <Flame className="h-3 w-3 text-amber-accent" />}
          {(n.symbols ?? []).slice(0, 3).map((s: string) => (
            <span key={s} className="rounded bg-primary/10 px-1.5 py-0.5 font-bold text-primary">{s.startsWith('^') ? s.slice(1) : s}</span>
          ))}
        </div>
      </div>
    </button>
  )
}
