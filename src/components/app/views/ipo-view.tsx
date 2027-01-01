'use client'

/**
 * IPO Center — structured primary market pipeline:
 *  - Active/Open issues as equal-height featured bidding cards with unified-scale subscription bars
 *  - Upcoming, Closed & Listed issues in a clean comparison table (listing price & gain for Listed; no stale GMP)
 *  - Honest "Sample data" indicator for simulated GMP & subscription figures
 */
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SkeletonBox, EmptyState } from '../atoms'
import { CompanyLogo } from '../company-logo'
import { formatINR } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { Loader2, BadgeCheck, CalendarClock, ChevronRight } from 'lucide-react'

const APPS_KEY = 'ts-ipo-apps-v1'

interface IpoApp {
  ipoId: string
  name: string
  lots: number
  price: number
  amount: number
  appliedAt: number
  resolved: boolean
  outcome: 'ALLOTTED' | 'REFUNDED' | null
  credited: number
}

function ipoSymbol(name: string): string {
  return name.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

function formatSignedINR(n: number): string {
  if (n < 0) return `-₹${Math.abs(n)}`
  if (n > 0) return `+₹${n}`
  return '₹0'
}

const STATUS_LABEL: Record<string, string> = {
  OPEN: 'Open',
  UPCOMING: 'Upcoming',
  CLOSED: 'Closed',
  LISTED: 'Listed',
}

const STATUS_STYLE: Record<string, string> = {
  OPEN: 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  UPCOMING: 'border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300',
  CLOSED: 'border-slate-500/30 bg-slate-500/12 text-slate-700 dark:text-slate-300',
  LISTED: 'border-indigo-500/30 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300',
}

function loadApps(): IpoApp[] {
  if (typeof window === 'undefined') return []
  try { return JSON.parse(window.localStorage.getItem(APPS_KEY) ?? '[]') } catch { return [] }
}
function saveApps(a: IpoApp[]) { window.localStorage.setItem(APPS_KEY, JSON.stringify(a)) }

export function IpoView() {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery<{ ipos: any[] }>({
    queryKey: ['ipos'],
    queryFn: () => api('/api/market/content?kind=ipos'),
    staleTime: 60000,
  })
  const [apps, setApps] = useState<IpoApp[]>(() => loadApps())
  const [applyFor, setApplyFor] = useState<any | null>(null)
  const [lots, setLots] = useState(1)
  const [busy, setBusy] = useState(false)
  const [detail, setDetail] = useState<any | null>(null)
  const [tab, setTab] = useState('all')
  const [smeOnly, setSmeOnly] = useState(false)

  const ipos = data?.ipos ?? []

  const shown = useMemo(() => {
    let rows = ipos
    if (tab !== 'all') rows = rows.filter(i => i.status.toLowerCase() === tab)
    if (smeOnly) rows = rows.filter(i => i.type === 'SME')
    return rows
  }, [ipos, tab, smeOnly])

  const openIpos = useMemo(() => shown.filter(i => i.status === 'OPEN'), [shown])
  const otherIpos = useMemo(() => shown.filter(i => i.status !== 'OPEN'), [shown])

  const apply = async () => {
    if (!applyFor) return
    const price = applyFor.priceBand[1]
    const amount = Math.round(price * applyFor.lotSize * lots)
    setBusy(true)
    try {
      await api('/api/portfolio/funds', { method: 'POST', body: JSON.stringify({ action: 'WITHDRAW', amount }) })
      const app: IpoApp = { ipoId: applyFor.id, name: applyFor.name, lots, price, amount, appliedAt: Date.now(), resolved: false, outcome: null, credited: 0 }
      const next = [app, ...loadApps()]
      saveApps(next); setApps(next)
      toast.success(`Applied for ${applyFor.name}`, { description: `${lots} lot(s) × ${applyFor.lotSize} @ ₹${price} — ₹${formatINR(amount)} blocked` })
      setApplyFor(null)
      setTimeout(() => window.dispatchEvent(new Event('tradesim:refresh-portfolio')), 400)
    } catch (e) {
      toast.error((e as Error).message)
    } finally { setBusy(false) }
  }

  const allotChance = (ipoId: string) => {
    let h = 0
    for (const ch of ipoId) h = (h * 31 + ch.charCodeAt(0)) >>> 0
    return (h % 100) < 55
  }

  const resolveApp = async (app: IpoApp, ipo: any) => {
    if (app.resolved) return app
    const alloted = allotChance(app.ipoId)
    let credited = 0
    try {
      if (alloted && ipo?.status === 'LISTED' && ipo.listingPrice) {
        credited = Math.round(ipo.listingPrice * ipo.lotSize * app.lots)
        await api('/api/portfolio/funds', { method: 'POST', body: JSON.stringify({ action: 'ADD', amount: credited }) })
      } else if (!alloted) {
        credited = app.amount
        await api('/api/portfolio/funds', { method: 'POST', body: JSON.stringify({ action: 'ADD', amount: credited }) })
      }
    } catch { /* refund failure — still resolve locally */ }
    const next = loadApps().map(a => (a === app ? { ...a, resolved: true, outcome: alloted ? 'ALLOTTED' : 'REFUNDED', credited } : a))
    saveApps(next); setApps(next)
    return next.find(a => a === app)!
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight">IPO Center</h1>
            <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              Sample data
            </span>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">Indian primary market pipeline</p>
        </div>
        <button
          onClick={() => setSmeOnly(s => !s)}
          className={cn(
            'rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors',
            smeOnly ? 'border-primary/40 bg-primary/12 text-primary' : 'border-border bg-card text-muted-foreground hover:text-foreground'
          )}
        >
          {smeOnly ? 'SME only: On' : 'Filter: SME'}
        </button>
      </div>

      {/* my applications */}
      {apps.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-4">
          <h2 className="mb-2.5 text-sm font-semibold">My IPO applications</h2>
          <div className="space-y-2">
            {apps.map((a, i) => {
              const ipo = ipos.find(x => x.id === a.ipoId)
              if (!a.resolved && ipo && (ipo.status === 'CLOSED' || ipo.status === 'LISTED')) {
                void resolveApp(a, ipo).then(() => qc.invalidateQueries({ queryKey: ['portfolio'] }))
              }
              return (
                <div key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3.5 py-2.5">
                  <div className="flex items-center gap-3">
                    <CompanyLogo symbol={ipoSymbol(a.name)} name={a.name} size={36} rounded="rounded-lg" />
                    <div>
                      <p className="text-sm font-semibold">{a.name} <span className="ml-1.5 text-xs font-normal text-muted-foreground">{a.lots} lot × {ipo?.lotSize ?? '—'} @ ₹{a.price}</span></p>
                      <p className="text-xs text-muted-foreground">₹{formatINR(a.amount)} blocked · {new Date(a.appliedAt).toLocaleString('en-IN', { dateStyle: 'medium' })}</p>
                    </div>
                  </div>
                  {!a.resolved ? (
                    <span className="flex items-center gap-1.5 rounded-lg bg-amber-500/12 px-2.5 py-1 text-xs font-semibold text-amber-accent"><CalendarClock className="h-3.5 w-3.5" /> Awaiting allotment</span>
                  ) : a.outcome === 'ALLOTTED' ? (
                    <span className="flex items-center gap-1.5 rounded-lg bg-up/12 px-2.5 py-1 text-xs font-semibold text-up"><BadgeCheck className="h-3.5 w-3.5" /> Allotted · ₹{formatINR(a.credited)} credited</span>
                  ) : (
                    <span className="rounded-lg bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">Not allotted · ₹{formatINR(a.credited)} refunded</span>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="nice-scroll flex h-auto w-full flex-wrap gap-1 rounded-xl p-1">
          <TabsTrigger value="all" className="rounded-lg px-3 py-1.5 text-xs">All</TabsTrigger>
          <TabsTrigger value="open" className="rounded-lg px-3 py-1.5 text-xs">Open</TabsTrigger>
          <TabsTrigger value="upcoming" className="rounded-lg px-3 py-1.5 text-xs">Upcoming</TabsTrigger>
          <TabsTrigger value="closed" className="rounded-lg px-3 py-1.5 text-xs">Closed</TabsTrigger>
          <TabsTrigger value="listed" className="rounded-lg px-3 py-1.5 text-xs">Listed</TabsTrigger>
        </TabsList>

        <TabsContent value={tab} className="mt-4 space-y-6">
          {isLoading && (
            <div className="grid gap-4 md:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => <SkeletonBox key={i} className="h-56 rounded-2xl" />)}
            </div>
          )}

          {/* Open IPOs — featured bidding cards with equal height & unified bar scale */}
          {openIpos.length > 0 && (
            <section className="space-y-3">
              {tab === 'all' && <h2 className="text-sm font-semibold text-foreground">Open for bidding</h2>}
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {openIpos.map(ipo => {
                  // Shared scale across QIB, NII, RII so bar lengths accurately match multipliers
                  const barScale = Math.max(25, ipo.subscription.QIB, ipo.subscription.NII, ipo.subscription.RII)
                  return (
                    <div
                      key={ipo.id}
                      onClick={() => setDetail(ipo)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetail(ipo) } }}
                      className="glass glass-hover flex h-full cursor-pointer flex-col rounded-2xl p-5 text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <CompanyLogo symbol={ipoSymbol(ipo.name)} name={ipo.name} size={44} rounded="rounded-xl" />
                          <div>
                            <p className="font-semibold text-foreground">{ipo.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {ipo.type === 'SME' ? 'SME' : 'Mainboard'} · ₹{formatINR(ipo.issueSizeCr, { decimals: 0 })} cr
                            </p>
                          </div>
                        </div>
                        <span className={cn('rounded-md border px-2 py-0.5 text-xs font-semibold', STATUS_STYLE[ipo.status])}>
                          {STATUS_LABEL[ipo.status]}
                        </span>
                      </div>

                      <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                        <div><p className="text-muted-foreground">Price band</p><p className="num font-semibold">₹{ipo.priceBand[0]}–{ipo.priceBand[1]}</p></div>
                        <div><p className="text-muted-foreground">Lot size</p><p className="num font-semibold">{ipo.lotSize}</p></div>
                        <div><p className="text-muted-foreground">Est. GMP</p><p className={cn('num font-semibold', ipo.gmp >= 0 ? 'text-up' : 'text-down')}>{formatSignedINR(ipo.gmp)}</p></div>
                      </div>

                      <div className="mt-4 space-y-2">
                        {[['QIB', ipo.subscription.QIB], ['NII', ipo.subscription.NII], ['RII', ipo.subscription.RII]].map(([label, val]) => (
                          <div key={label as string} className="flex items-center gap-2">
                            <span className="w-8 text-xs font-medium text-muted-foreground">{label}</span>
                            <Progress value={Math.min(100, ((val as number) / barScale) * 100)} className="h-1.5 flex-1" />
                            <span className="num w-14 text-right text-xs font-semibold">{(val as number).toFixed(1)}×</span>
                          </div>
                        ))}
                      </div>

                      <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{ipo.about}</p>

                      <div className="mt-auto pt-4">
                        <Button
                          size="sm"
                          className="gradient-primary h-9 w-full text-xs font-semibold text-primary-foreground"
                          onClick={e => { e.stopPropagation(); setApplyFor(ipo); setLots(1) }}
                        >
                          Apply now
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {/* Upcoming / Closed / Listed IPOs — clean structured table */}
          {otherIpos.length > 0 && (
            <section className="space-y-3">
              {tab === 'all' && <h2 className="text-sm font-semibold text-foreground">Upcoming, closed & listed issues</h2>}
              <div className="overflow-hidden rounded-2xl border border-border bg-card">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border bg-muted/40 text-xs font-medium text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3">Company</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Price / Issue</th>
                        <th className="px-4 py-3">Issue size</th>
                        <th className="px-4 py-3">{tab === 'listed' ? 'Listing outcome' : 'GMP / Outcome'}</th>
                        <th className="px-4 py-3 text-right">Schedule</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {otherIpos.map(ipo => {
                        const isListed = ipo.status === 'LISTED'
                        return (
                          <tr
                            key={ipo.id}
                            onClick={() => setDetail(ipo)}
                            className="cursor-pointer transition-colors hover:bg-muted/40"
                          >
                            <td className="px-4 py-3.5">
                              <div className="flex items-center gap-3">
                                <CompanyLogo symbol={ipoSymbol(ipo.name)} name={ipo.name} size={36} rounded="rounded-lg" />
                                <div>
                                  <p className="font-semibold text-foreground">{ipo.name}</p>
                                  <p className="text-xs text-muted-foreground">
                                    {ipo.type === 'SME' ? 'SME' : 'Mainboard'} · Lot {ipo.lotSize}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <span className={cn('inline-block rounded-md border px-2.5 py-0.5 text-xs font-semibold', STATUS_STYLE[ipo.status])}>
                                {STATUS_LABEL[ipo.status]}
                              </span>
                            </td>
                            <td className="num px-4 py-3.5 text-xs font-semibold">
                              {isListed ? `₹${ipo.priceBand[1]}` : `₹${ipo.priceBand[0]}–${ipo.priceBand[1]}`}
                            </td>
                            <td className="num px-4 py-3.5 text-xs text-muted-foreground">
                              ₹{formatINR(ipo.issueSizeCr, { decimals: 0 })} cr
                            </td>
                            <td className="px-4 py-3.5 text-xs">
                              {isListed ? (
                                <div className="flex items-center gap-2">
                                  <span className="num font-semibold text-foreground">₹{ipo.listingPrice}</span>
                                  <span className={cn('num font-semibold', (ipo.listingGainPct ?? 0) >= 0 ? 'text-up' : 'text-down')}>
                                    {(ipo.listingGainPct ?? 0) >= 0 ? '+' : ''}{ipo.listingGainPct}%
                                  </span>
                                </div>
                              ) : ipo.status === 'CLOSED' ? (
                                <div className="flex items-center gap-2">
                                  <span className="num font-semibold text-foreground">{ipo.totalSubscription.toFixed(1)}× sub</span>
                                  <span className={cn('num font-medium', ipo.gmp >= 0 ? 'text-up' : 'text-down')}>
                                    {formatSignedINR(ipo.gmp)}
                                  </span>
                                </div>
                              ) : (
                                <span className={cn('num font-semibold', ipo.gmp >= 0 ? 'text-up' : 'text-down')}>
                                  Est. {formatSignedINR(ipo.gmp)}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-right text-xs text-muted-foreground">
                              <span className="inline-flex items-center gap-1">
                                <span className="num">{isListed ? `Listed ${ipo.listingDate}` : `${ipo.openDate} → ${ipo.closeDate}`}</span>
                                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {!isLoading && shown.length === 0 && (
            <EmptyState icon="box" title="No IPOs in this filter" body="Try switching tabs or clearing the SME filter." />
          )}
        </TabsContent>
      </Tabs>

      {/* detail dialog */}
      <Dialog open={!!detail} onOpenChange={o => !o && setDetail(null)}>
        <DialogContent className="border-border bg-popover sm:max-w-md">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-3">
                  <CompanyLogo symbol={ipoSymbol(detail.name)} name={detail.name} size={40} rounded="rounded-xl" />
                  <div>
                    <span>{detail.name}</span>
                    <div className="mt-0.5 flex items-center gap-2 text-xs font-normal text-muted-foreground">
                      <span>{detail.type === 'SME' ? 'SME' : 'Mainboard'} IPO</span>
                      <span className={cn('rounded border px-1.5 py-0.5 text-xs font-semibold', STATUS_STYLE[detail.status])}>
                        {STATUS_LABEL[detail.status]}
                      </span>
                    </div>
                  </div>
                </DialogTitle>
                <DialogDescription className="sr-only">IPO details for {detail.name}</DialogDescription>
              </DialogHeader>
              <p className="text-sm leading-relaxed text-muted-foreground">{detail.about}</p>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <InfoRow label={detail.status === 'LISTED' ? 'Issue price' : 'Price band'} v={detail.status === 'LISTED' ? `₹${detail.priceBand[1]}` : `₹${detail.priceBand[0]} – ₹${detail.priceBand[1]}`} />
                <InfoRow label="Lot size" v={String(detail.lotSize)} />
                <InfoRow label="Issue size" v={`₹${formatINR(detail.issueSizeCr, { decimals: 0 })} cr`} />
                <InfoRow label="Open – Close" v={`${detail.openDate} → ${detail.closeDate}`} />
                {detail.status === 'LISTED' && detail.listingPrice ? (
                  <>
                    <InfoRow label="Listed at" v={`₹${detail.listingPrice}`} />
                    <InfoRow label="Listing gain" v={`${(detail.listingGainPct ?? 0) >= 0 ? '+' : ''}${detail.listingGainPct}%`} />
                  </>
                ) : (
                  <>
                    <InfoRow label="Total subscription" v={detail.status === 'UPCOMING' ? 'Opens soon' : `${detail.totalSubscription.toFixed(1)}×`} />
                    <InfoRow label="Est. GMP (sample)" v={formatSignedINR(detail.gmp)} />
                  </>
                )}
              </div>
              {detail.status !== 'UPCOMING' && detail.status !== 'LISTED' && (
                <div className="space-y-1.5 rounded-xl border border-border bg-muted/40 p-3">
                  <p className="text-xs font-semibold">Category subscription (sample)</p>
                  {[['QIB', detail.subscription.QIB], ['NII', detail.subscription.NII], ['RII', detail.subscription.RII], ['EMP', detail.subscription.EMP]].map(([l, v]) => (
                    <div key={l as string} className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">{l}</span>
                      <span className="num font-semibold">{(v as number).toFixed(1)}×</span>
                    </div>
                  ))}
                </div>
              )}
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setDetail(null)}>Close</Button>
                {detail.status === 'OPEN' && (
                  <Button className="gradient-primary font-semibold text-primary-foreground" onClick={() => { setDetail(null); setApplyFor(detail); setLots(1) }}>
                    Apply now
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* apply dialog */}
      <Dialog open={!!applyFor} onOpenChange={o => !o && setApplyFor(null)}>
        <DialogContent className="border-border bg-popover sm:max-w-sm">
          {applyFor && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2.5">
                  <CompanyLogo symbol={ipoSymbol(applyFor.name)} name={applyFor.name} size={32} rounded="rounded-lg" />
                  Apply — {applyFor.name}
                </DialogTitle>
                <DialogDescription className="text-xs">Application amount is blocked from your virtual wallet via the funds ledger.</DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Lots (1 lot = {applyFor.lotSize} shares)</Label>
                  <Input type="number" min={1} value={lots} onChange={e => setLots(Math.max(1, Math.floor(Number(e.target.value) || 1)))} className="num border-border bg-muted" />
                </div>
                <div className="space-y-1.5 rounded-xl border border-border bg-muted/40 p-3 text-xs">
                  <div className="flex justify-between"><span className="text-muted-foreground">Bid price (cut-off)</span><span className="num font-semibold">₹{applyFor.priceBand[1]}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">Shares</span><span className="num font-semibold">{applyFor.lotSize * lots}</span></div>
                  <div className="flex justify-between border-t border-border pt-1.5"><span className="font-semibold">Application amount</span><span className="num font-bold">₹{formatINR(applyFor.priceBand[1] * applyFor.lotSize * lots)}</span></div>
                </div>
                <p className="text-xs text-muted-foreground">Allotment is simulated at close: winners receive listing value, others get a full refund.</p>
              </div>
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setApplyFor(null)}>Cancel</Button>
                <Button className="gradient-primary font-semibold text-primary-foreground" onClick={apply} disabled={busy}>
                  {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Confirm application
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function InfoRow({ label, v }: { label: string; v: string }) {
  return (
    <div className="rounded-lg bg-muted/50 px-2.5 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="num mt-0.5 font-semibold">{v}</p>
    </div>
  )
}
