'use client'

/**
 * Market Calendars — every date the market cares about in one screen:
 * economic events, earnings, IPO timeline, F&O expiries, dividends,
 * trading holidays, FII/DII flows and bulk & block deals.
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SkeletonBox, EmptyState, PnlText, PriceCell, ChangePill } from '../atoms'
import { prettySymbol, formatINR } from '@/lib/format'
import { navigate } from '@/lib/hash-router'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Card, CardContent } from '@/components/ui/card'
import { CompanyLogo } from '../company-logo'
import { cn } from '@/lib/utils'
import { CalendarDays, Globe2, Building2, Zap, IndianRupee, Plane, Activity, Boxes, Flame } from 'lucide-react'

interface CalendarData {
  economic: Array<{ date: string; time: string; event: string; impact: 'HIGH' | 'MEDIUM' | 'LOW'; previous: string; forecast: string }>
  earnings: Array<{ symbol: string; name: string; date: string; quarter: string; epsEstimate: number; prevEps: number }>
  fiiDii: Array<{ date: string; fii: number; dii: number }>
  bulkDeals: Array<{ symbol: string; name: string; client: string; type: string; side: string; quantity: number; price: number; valueCr: number }>
  holidays: Array<{ date: string; day: string; occasion: string }>
}

export function CalendarView() {
  const { data: cal, isLoading } = useQuery<CalendarData>({
    queryKey: ['calendar'],
    queryFn: () => api<CalendarData>('/api/market/content?kind=calendar'),
    staleTime: 120000,
  })
  const { data: ipoData } = useQuery<{ ipos: any[] }>({
    queryKey: ['cal-ipos'],
    queryFn: () => api('/api/market/content?kind=ipos'),
    staleTime: 120000,
  })
  const { data: divData } = useQuery<{ dividends: Array<{ symbol: string; date: string; amount: number; type: string }> }>({
    queryKey: ['cal-dividends'],
    queryFn: () => api('/api/market/content?kind=dividends'),
    staleTime: 120000,
  })
  const { data: chainData } = useQuery<{ chain: any }>({
    queryKey: ['cal-expiry'],
    queryFn: () => api('/api/market/options/%5ENSEI'),
    staleTime: 120000,
  })

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
            <CalendarDays className="h-6 w-6 text-primary" /> Market Calendars
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Economic events, earnings, IPOs, expiries, dividends, holidays and institutional flows</p>
        </div>
        <span className="flex items-center gap-1.5 rounded-full border border-up/30 bg-up/10 px-2.5 py-1 text-[11px] font-semibold text-up">
          <span className="h-1.5 w-1.5 rounded-full bg-up live-dot" /> Synced with real-time market data
        </span>
      </div>

      <Tabs defaultValue="economic">
        <TabsList className="nice-scroll flex h-auto w-full flex-wrap gap-1 rounded-xl p-1">
          <TabsTrigger value="economic" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><Globe2 className="h-3.5 w-3.5" /> Economic</TabsTrigger>
          <TabsTrigger value="earnings" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><Flame className="h-3.5 w-3.5" /> Earnings</TabsTrigger>
          <TabsTrigger value="ipo" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><Building2 className="h-3.5 w-3.5" /> IPO</TabsTrigger>
          <TabsTrigger value="expiry" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><Zap className="h-3.5 w-3.5" /> F&O Expiry</TabsTrigger>
          <TabsTrigger value="dividends" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><IndianRupee className="h-3.5 w-3.5" /> Dividends</TabsTrigger>
          <TabsTrigger value="holidays" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><Plane className="h-3.5 w-3.5" /> Holidays</TabsTrigger>
          <TabsTrigger value="flows" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><Activity className="h-3.5 w-3.5" /> FII / DII</TabsTrigger>
          <TabsTrigger value="deals" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><Boxes className="h-3.5 w-3.5" /> Bulk &amp; Block</TabsTrigger>
        </TabsList>

        {/* ---------- ECONOMIC ---------- */}
        <TabsContent value="economic" className="mt-4">
          <div className="glass overflow-hidden rounded-2xl">
            <table className="w-full min-w-[620px] text-sm">
              <thead><tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="py-2.5 pl-4 pr-2 font-semibold">Date</th><th className="px-2 py-2.5 font-semibold">Time</th>
                <th className="px-2 py-2.5 font-semibold">Event</th><th className="px-2 py-2.5 text-right font-semibold">Previous</th>
                <th className="px-2 py-2.5 text-right font-semibold">Forecast</th><th className="py-2.5 pr-4 text-right font-semibold">Impact</th>
              </tr></thead>
              <tbody>
                {(cal?.economic ?? []).map((e, i) => (
                  <tr key={i} className="border-b border-border/60 last:border-0">
                    <td className="num py-2.5 pl-4 pr-2 font-semibold">{fmtDate(e.date)}</td>
                    <td className="num px-2 py-2.5 text-xs text-muted-foreground">{e.time} IST</td>
                    <td className="px-2 py-2.5 font-medium">{e.event}</td>
                    <td className="num px-2 py-2.5 text-right text-xs text-muted-foreground">{e.previous}</td>
                    <td className="num px-2 py-2.5 text-right text-xs">{e.forecast}</td>
                    <td className="py-2.5 pr-4 text-right"><ImpactChip impact={e.impact} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {isLoading && <div className="space-y-2 p-4">{Array.from({ length: 6 }).map((_, i) => <SkeletonBox key={i} className="h-9" />)}</div>}
          </div>
        </TabsContent>

        {/* ---------- EARNINGS ---------- */}
        <TabsContent value="earnings" className="mt-4">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {(cal?.earnings ?? []).map(e => (
              <Card key={e.symbol} className="glass-hover cursor-pointer" onClick={() => navigate(`/stock/${encodeURIComponent(e.symbol)}`)}>
                <CardContent className="p-4">
                  <div className="flex items-center gap-2.5">
                    <CompanyLogo symbol={e.symbol} name={e.name} size={30} />
                    <div className="min-w-0">
                      <p className="truncate font-bold">{prettySymbol(e.symbol)}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{e.name}</p>
                    </div>
                    <span className="ml-auto rounded-lg bg-primary/10 px-2 py-1 text-[10px] font-bold text-primary">{e.quarter}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                    <div><p className="text-muted-foreground">Date</p><p className="num font-semibold">{fmtDate(e.date)}</p></div>
                    <div><p className="text-muted-foreground">EPS est.</p><p className="num font-semibold">₹{e.epsEstimate.toFixed(2)}</p></div>
                    <div><p className="text-muted-foreground">Prev EPS</p><p className="num font-semibold">₹{e.prevEps.toFixed(2)}</p></div>
                  </div>
                </CardContent>
              </Card>
            ))}
            {isLoading && Array.from({ length: 9 }).map((_, i) => <SkeletonBox key={i} className="h-32 rounded-2xl" />)}
          </div>
        </TabsContent>

        {/* ---------- IPO ---------- */}
        <TabsContent value="ipo" className="mt-4">
          <IpoTimeline ipos={ipoData?.ipos ?? []} />
        </TabsContent>

        {/* ---------- EXPIRY ---------- */}
        <TabsContent value="expiry" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="glass rounded-2xl p-4">
              <h3 className="mb-3 text-sm font-bold">Upcoming NIFTY weekly &amp; monthly expiries</h3>
              <div className="space-y-2">
                {(chainData?.chain?.expiries ?? []).map((e: any, i: number) => (
                  <div key={e.expiry} className="flex items-center justify-between rounded-xl border border-border bg-black/20 px-3.5 py-2.5">
                    <div className="flex items-center gap-3">
                      <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg text-[11px] font-extrabold', i === 0 ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground')}>{e.daysToExpiry === 0 ? '0d' : `${e.daysToExpiry}d`}</span>
                      <div>
                        <p className="text-sm font-bold">{fmtDate(e.expiry)} {i === 0 && <span className="ml-1 rounded bg-amber-400/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-accent">NEXT</span>}</p>
                        <p className="text-[11px] text-muted-foreground">{e.daysToExpiry === 0 ? 'Expires today — SQ off by 3:30 PM' : 'Weekly expiry'}</p>
                      </div>
                    </div>
                    <div className="text-right text-xs">
                      <p className="text-muted-foreground">Max pain <b className="num text-foreground">{e.maxPain?.toLocaleString('en-IN')}</b></p>
                      <p className="text-muted-foreground">PCR <b className="num text-foreground">{e.pcr?.toFixed(2)}</b></p>
                    </div>
                  </div>
                ))}
                {!chainData && Array.from({ length: 4 }).map((_, i) => <SkeletonBox key={i} className="h-14 rounded-xl" />)}
              </div>
            </div>
            <div className="glass rounded-2xl p-4">
              <h3 className="mb-3 text-sm font-bold">Futures contract expiry ladder</h3>
              <div className="space-y-2">
                {(chainData?.futures ?? []).map(f => (
                  <div key={f.expiry} className="flex items-center justify-between rounded-xl border border-border bg-black/20 px-3.5 py-2.5">
                    <div>
                      <p className="text-sm font-bold">NIFTY FUT · {fmtDate(f.expiry)}</p>
                      <p className="text-[11px] text-muted-foreground">Basis +₹{f.basis.toFixed(2)} · OI {f.oi.toLocaleString('en-IN')}</p>
                    </div>
                    <PriceCell value={f.ltp} className="font-bold" />
                  </div>
                ))}
                {!chainData && Array.from({ length: 3 }).map((_, i) => <SkeletonBox key={i} className="h-14 rounded-xl" />)}
              </div>
            </div>
          </div>
        </TabsContent>

        {/* ---------- DIVIDENDS ---------- */}
        <TabsContent value="dividends" className="mt-4">
          <div className="glass overflow-hidden rounded-2xl">
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="py-2.5 pl-4 pr-2 font-semibold">Company</th><th className="px-2 py-2.5 font-semibold">Ex-date</th>
                <th className="px-2 py-2.5 text-right font-semibold">Amount / share</th><th className="py-2.5 pr-4 text-right font-semibold">Type</th>
              </tr></thead>
              <tbody>
                {(divData?.dividends ?? []).map((d, i) => (
                  <tr key={i} className="row-hover cursor-pointer border-b border-border/60 last:border-0" onClick={() => navigate(`/stock/${encodeURIComponent(d.symbol)}`)}>
                    <td className="py-2.5 pl-4 pr-2">
                      <div className="flex items-center gap-2.5">
                        <CompanyLogo symbol={d.symbol} name={d.symbol} size={26} />
                        <p className="font-semibold">{prettySymbol(d.symbol)}</p>
                      </div>
                    </td>
                    <td className="num px-2 py-2.5 text-xs">{fmtDate(d.date)}</td>
                    <td className="num px-2 py-2.5 text-right font-semibold">₹{d.amount.toFixed(2)}</td>
                    <td className="py-2.5 pr-4 text-right"><span className="rounded bg-up/10 px-1.5 py-0.5 text-[10px] font-bold text-up">{d.type}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(divData?.dividends?.length ?? 0) === 0 && <div className="p-4"><EmptyState icon="box" title="No dividends in the window" body="NIFTY-50 companies announce dividends through the year — this fills up as ex-dates approach." /></div>}
          </div>
        </TabsContent>

        {/* ---------- HOLIDAYS ---------- */}
        <TabsContent value="holidays" className="mt-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(cal?.holidays ?? []).map(h => (
              <div key={h.date} className="glass rounded-xl p-3.5">
                <p className="num text-sm font-bold">{fmtDate(h.date)}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{h.day}</p>
                <p className="mt-1.5 text-sm font-medium">{h.occasion}</p>
              </div>
            ))}
          </div>
        </TabsContent>

        {/* ---------- FII / DII ---------- */}
        <TabsContent value="flows" className="mt-4">
          <FiiDiiChart rows={cal?.fiiDii ?? []} />
        </TabsContent>

        {/* ---------- DEALS ---------- */}
        <TabsContent value="deals" className="mt-4">
          <div className="glass overflow-hidden rounded-2xl">
            <table className="w-full min-w-[680px] text-sm">
              <thead><tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="py-2.5 pl-4 pr-2 font-semibold">Stock</th><th className="px-2 py-2.5 font-semibold">Client</th>
                <th className="px-2 py-2.5 font-semibold">Type</th><th className="px-2 py-2.5 text-right font-semibold">Side</th>
                <th className="px-2 py-2.5 text-right font-semibold">Quantity</th><th className="px-2 py-2.5 text-right font-semibold">Price</th>
                <th className="py-2.5 pr-4 text-right font-semibold">Value</th>
              </tr></thead>
              <tbody>
                {(cal?.bulkDeals ?? []).map((d, i) => (
                  <tr key={i} className="row-hover cursor-pointer border-b border-border/60 last:border-0" onClick={() => navigate(`/stock/${encodeURIComponent(d.symbol)}`)}>
                    <td className="py-2.5 pl-4 pr-2">
                      <div className="flex items-center gap-2.5">
                        <CompanyLogo symbol={d.symbol} name={d.name} size={26} />
                        <div><p className="font-semibold">{prettySymbol(d.symbol)}</p><p className="text-[10px] text-muted-foreground">{d.name}</p></div>
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-xs">{d.client}</td>
                    <td className="px-2 py-2.5"><span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">{d.type}</span></td>
                    <td className="px-2 py-2.5 text-right"><span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold', d.side === 'BUY' ? 'bg-up/15 text-up' : 'bg-down/15 text-down')}>{d.side}</span></td>
                    <td className="num px-2 py-2.5 text-right text-xs">{d.quantity.toLocaleString('en-IN')}</td>
                    <td className="num px-2 py-2.5 text-right text-xs">₹{d.price.toFixed(2)}</td>
                    <td className="num py-2.5 pr-4 text-right text-xs font-semibold">₹{d.valueCr.toFixed(1)} cr</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {isLoading && <div className="space-y-2 p-4">{Array.from({ length: 8 }).map((_, i) => <SkeletonBox key={i} className="h-9" />)}</div>}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

function IpoTimeline({ ipos }: { ipos: any[] }) {
  if (ipos.length === 0) return <EmptyState icon="box" title="IPO pipeline loading" body="Fresh IPO data arrives every morning." />
  const groups = ['OPEN', 'UPCOMING', 'CLOSED', 'LISTED'] as const
  const titles = { OPEN: 'Open now — apply before close', UPCOMING: 'Upcoming', CLOSED: 'Closed — awaiting allotment', LISTED: 'Recently listed' } as Record<string, string>
  return (
    <div className="space-y-5">
      {groups.map(g => {
        const rows = ipos.filter(i => i.status === g)
        if (rows.length === 0) return null
        return (
          <div key={g}>
            <h3 className="mb-2 text-sm font-bold">{titles[g]}</h3>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {rows.map(ipo => (
                <div key={ipo.id} className="glass glass-hover rounded-2xl p-4">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-xs font-extrabold text-white">{ipo.logoText}</span>
                      <div>
                        <p className="font-bold">{ipo.name}</p>
                        <p className="text-[11px] text-muted-foreground">{ipo.type} · ₹{formatINR(ipo.issueSizeCr, { decimals: 0 })} cr · lot {ipo.lotSize}</p>
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                    <div><p className="text-muted-foreground">Band</p><p className="num font-semibold">₹{ipo.priceBand[0]}–{ipo.priceBand[1]}</p></div>
                    <div><p className="text-muted-foreground">Opens</p><p className="num font-semibold">{fmtDate(ipo.openDate)}</p></div>
                    {ipo.status === 'LISTED' ? (
                      <div><p className="text-muted-foreground">Listing</p><PnlText value={ipo.listingGainPct} format="pct" /></div>
                    ) : (
                      <div><p className="text-muted-foreground">GMP</p><p className={cn('num font-semibold', ipo.gmp >= 0 ? 'text-up' : 'text-down')}>₹{ipo.gmp}</p></div>
                    )}
                  </div>
                  <p className="mt-2.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">{ipo.about}</p>
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function FiiDiiChart({ rows }: { rows: Array<{ date: string; fii: number; dii: number }> }) {
  const max = Math.max(...rows.flatMap(r => [Math.abs(r.fii), Math.abs(r.dii)]), 1)
  return (
    <div className="glass rounded-2xl p-4">
      <h3 className="mb-3 text-sm font-bold">Daily FII vs DII cash flows (₹ crore)</h3>
      <div className="space-y-1.5">
        {rows.map(r => (
          <div key={r.date} className="flex items-center gap-3">
            <span className="num w-20 shrink-0 text-[11px] text-muted-foreground">{fmtDate(r.date)}</span>
            <div className="flex flex-1 items-center gap-1">
              <div className="flex h-5 flex-1 justify-end rounded-l bg-muted/50">
                {r.fii < 0 && <div className="h-full rounded-l bg-down/70" style={{ width: `${(Math.abs(r.fii) / max) * 100}%` }} />}
              </div>
              <div className="h-6 w-px bg-border" />
              <div className="flex h-5 flex-1 rounded-r bg-muted/50">
                {r.fii >= 0 && <div className="h-full rounded-r bg-up/70" style={{ width: `${(r.fii / max) * 100}%` }} />}
              </div>
            </div>
            <div className="flex flex-1 items-center gap-1">
              <div className="flex h-5 flex-1 justify-end rounded-l bg-muted/50">
                {r.dii < 0 && <div className="h-full rounded-l bg-down/70" style={{ width: `${(Math.abs(r.dii) / max) * 100}%` }} />}
              </div>
              <div className="h-6 w-px bg-border" />
              <div className="flex h-5 flex-1 rounded-r bg-muted/50">
                {r.dii >= 0 && <div className="h-full rounded-r bg-up/70" style={{ width: `${(r.dii / max) * 100}%` }} />}
              </div>
            </div>
            <span className="hidden w-28 text-right text-[11px] sm:block">
              <span className={cn('num', r.fii >= 0 ? 'text-up' : 'text-down')}>FII {r.fii >= 0 ? '+' : ''}{r.fii.toLocaleString('en-IN')}</span>
              <span className={cn('num ml-1.5', r.dii >= 0 ? 'text-up' : 'text-down')}>DII {r.dii >= 0 ? '+' : ''}{r.dii.toLocaleString('en-IN')}</span>
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">Green = net buying, red = net selling. Provisional exchange data, refreshed every session.</p>
    </div>
  )
}

function ImpactChip({ impact }: { impact: string }) {
  return (
    <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold',
      impact === 'HIGH' ? 'bg-down/15 text-down' : impact === 'MEDIUM' ? 'bg-amber-500/15 text-amber-accent' : 'bg-muted text-muted-foreground')}>
      {impact}
    </span>
  )
}

function fmtDate(iso: string): string {
  if (!iso) return '—'
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`)
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
}
