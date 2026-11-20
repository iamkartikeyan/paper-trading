'use client'

/**
 * IPO Center — full pipeline: upcoming / open / closed / listed tabs, SME
 * filter, detail dialogs, subscription bars, GMP and a real apply flow that
 * debits the application amount from your virtual wallet through the funds
 * ledger and credits the refund/listing proceeds on resolution.
 */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import { api } from '@/lib/api'
import { useQueryClient } from '@tanstack/react-query'
import { SkeletonBox, PnlText, EmptyState } from '../atoms'
import { formatINR } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { Building2, Loader2, BadgeCheck, CalendarClock } from 'lucide-react'

const APPS_KEY = 'ts-ipo-apps-v1'

interface IpoApp { ipoId: string; name: string; lots: number; price: number; amount: number; appliedAt: number; resolved: boolean; outcome: 'ALLOTTED' | 'REFUNDED' | null; credited: number }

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
  const counts = useMemo(() => ({
    all: ipos.length,
    open: ipos.filter(i => i.status === 'OPEN').length,
    upcoming: ipos.filter(i => i.status === 'UPCOMING').length,
    closed: ipos.filter(i => i.status === 'CLOSED').length,
    listed: ipos.filter(i => i.status === 'LISTED').length,
  }), [ipos])

  const shown = useMemo(() => {
    let rows = ipos
    if (tab !== 'all') rows = rows.filter(i => i.status.toLowerCase() === tab)
    if (smeOnly) rows = rows.filter(i => i.type === 'SME')
    return rows
  }, [ipos, tab, smeOnly])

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

  // deterministic allotment: seeded per application
  const allotChance = (ipoId: string) => {
    let h = 0
    for (const ch of ipoId) h = (h * 31 + ch.charCodeAt(0)) >>> 0
    return (h % 100) < 55 // 55% retail allotment odds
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
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
            <Building2 className="h-6 w-6 text-primary" /> IPO Center
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Upcoming, open and listed IPOs with GMP, subscription and one-tap application</p>
        </div>
        <button onClick={() => setSmeOnly(s => !s)} className={cn('rounded-lg px-3 py-1.5 text-xs font-bold transition-colors', smeOnly ? 'bg-primary/15 text-primary ring-1 ring-primary/30' : 'glass text-muted-foreground')}>
          {smeOnly ? 'SME only: ON' : 'Show SME IPOs'}
        </button>
      </div>

      {/* my applications */}
      {apps.length > 0 && (
        <div className="glass rounded-2xl p-4">
          <h3 className="mb-2.5 text-sm font-bold">My IPO applications</h3>
          <div className="space-y-2">
            {apps.map((a, i) => {
              const ipo = ipos.find(x => x.id === a.ipoId)
              if (!a.resolved && ipo && (ipo.status === 'CLOSED' || ipo.status === 'LISTED')) {
                void resolveApp(a, ipo).then(() => qc.invalidateQueries({ queryKey: ['portfolio'] }))
              }
              return (
                <div key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-black/20 px-3.5 py-2.5">
                  <div>
                    <p className="text-sm font-bold">{a.name} <span className="ml-1.5 text-[11px] font-medium text-muted-foreground">{a.lots} lot × {ipo?.lotSize ?? '—'} @ ₹{a.price}</span></p>
                    <p className="text-[11px] text-muted-foreground">₹{formatINR(a.amount)} blocked · {new Date(a.appliedAt).toLocaleString('en-IN', { dateStyle: 'medium' })}</p>
                  </div>
                  {!a.resolved ? (
                    <span className="flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-accent"><CalendarClock className="h-3 w-3" /> Awaiting allotment</span>
                  ) : a.outcome === 'ALLOTTED' ? (
                    <span className="flex items-center gap-1.5 rounded-lg bg-up/15 px-2 py-1 text-[10px] font-bold text-up"><BadgeCheck className="h-3 w-3" /> Allotted · ₹{formatINR(a.credited)} credited</span>
                  ) : (
                    <span className="rounded-lg bg-muted px-2 py-1 text-[10px] font-bold text-muted-foreground">Not allotted · ₹{formatINR(a.credited)} refunded</span>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="nice-scroll flex h-auto w-full flex-wrap gap-1 rounded-xl p-1">
          <TabsTrigger value="all" className="rounded-lg px-3 py-1.5 text-xs">All ({counts.all})</TabsTrigger>
          <TabsTrigger value="open" className="rounded-lg px-3 py-1.5 text-xs">Open ({counts.open})</TabsTrigger>
          <TabsTrigger value="upcoming" className="rounded-lg px-3 py-1.5 text-xs">Upcoming ({counts.upcoming})</TabsTrigger>
          <TabsTrigger value="closed" className="rounded-lg px-3 py-1.5 text-xs">Closed ({counts.closed})</TabsTrigger>
          <TabsTrigger value="listed" className="rounded-lg px-3 py-1.5 text-xs">Listed ({counts.listed})</TabsTrigger>
        </TabsList>

        <TabsContent value={tab} className="mt-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {isLoading && Array.from({ length: 6 }).map((_, i) => <SkeletonBox key={i} className="h-56 rounded-2xl" />)}
            {shown.map(ipo => (
              <motion.div key={ipo.id} whileHover={{ y: -2 }} className="glass glass-hover rounded-2xl p-5">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-sm font-extrabold text-white">{ipo.logoText}</span>
                    <div>
                      <p className="font-bold">{ipo.name}</p>
                      <p className="text-[11px] text-muted-foreground">{ipo.type} · ₹{formatINR(ipo.issueSizeCr, { decimals: 0 })} cr</p>
                    </div>
                  </div>
                  <span className={cn('rounded-md px-2 py-0.5 text-[10px] font-bold',
                    ipo.status === 'OPEN' ? 'bg-up/10 text-up' : ipo.status === 'UPCOMING' ? 'bg-amber-500/10 text-amber-accent' : ipo.status === 'LISTED' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
                    {ipo.status}
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                  <div><p className="text-muted-foreground">Price band</p><p className="num font-semibold">₹{ipo.priceBand[0]}–{ipo.priceBand[1]}</p></div>
                  <div><p className="text-muted-foreground">Lot size</p><p className="num font-semibold">{ipo.lotSize}</p></div>
                  <div><p className="text-muted-foreground">GMP</p><p className={cn('num font-semibold', ipo.gmp >= 0 ? 'text-up' : 'text-down')}>{ipo.gmp >= 0 ? '+' : ''}₹{ipo.gmp}</p></div>
                </div>
                {ipo.status !== 'UPCOMING' && (
                  <div className="mt-3 space-y-1.5">
                    {[['QIB', ipo.subscription.QIB, 30], ['NII', ipo.subscription.NII, 15], ['RII', ipo.subscription.RII, 10]].map(([label, val, cap]) => (
                      <div key={label as string} className="flex items-center gap-2">
                        <span className="w-9 text-[10px] font-bold text-muted-foreground">{label}</span>
                        <Progress value={Math.min(100, ((val as number) / (cap as number)) * 100)} className="h-1.5 flex-1" />
                        <span className="num w-14 text-right text-[10px] font-semibold">{(val as number).toFixed(1)}×</span>
                      </div>
                    ))}
                  </div>
                )}
                <p className="mt-3 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">{ipo.about}</p>
                <div className="mt-3 flex gap-2">
                  <Button variant="outline" size="sm" className="h-8 flex-1 border-border text-xs" onClick={() => setDetail(ipo)}>Details</Button>
                  {ipo.status === 'OPEN' && (
                    <Button size="sm" className="gradient-primary h-8 flex-1 text-xs font-bold text-white" onClick={() => { setApplyFor(ipo); setLots(1) }}>Apply now</Button>
                  )}
                </div>
              </motion.div>
            ))}
          </div>
          {!isLoading && shown.length === 0 && <EmptyState icon="box" title="No IPOs in this bucket" body="The pipeline refreshes every morning — check back tomorrow." />}
        </TabsContent>
      </Tabs>

      {/* detail dialog */}
      <Dialog open={!!detail} onOpenChange={o => !o && setDetail(null)}>
        <DialogContent className="border-border bg-popover/97 backdrop-blur-xl sm:max-w-md">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2.5"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-xs font-extrabold text-white">{detail.logoText}</span> {detail.name}</DialogTitle>
                <DialogDescription className="text-xs">{detail.type} IPO · {detail.status}</DialogDescription>
              </DialogHeader>
              <p className="text-sm leading-relaxed text-muted-foreground">{detail.about}</p>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <InfoRow label="Price band" v={`₹${detail.priceBand[0]} – ₹${detail.priceBand[1]}`} />
                <InfoRow label="Lot size" v={String(detail.lotSize)} />
                <InfoRow label="Issue size" v={`₹${formatINR(detail.issueSizeCr, { decimals: 0 })} cr`} />
                <InfoRow label="Opens" v={detail.openDate} />
                <InfoRow label="Closes" v={detail.closeDate} />
                <InfoRow label="Total subscription" v={`${detail.totalSubscription}×`} />
                <InfoRow label="Market GMP" v={`₹${detail.gmp}`} />
                {detail.listingPrice && <InfoRow label="Listed at" v={`₹${detail.listingPrice} (${detail.listingGainPct >= 0 ? '+' : ''}${detail.listingGainPct}%)`} />}
              </div>
              <div className="space-y-1.5 rounded-xl border border-border bg-black/25 p-3">
                <p className="text-xs font-bold">Category subscription</p>
                {[['QIB', detail.subscription.QIB], ['NII', detail.subscription.NII], ['RII', detail.subscription.RII], ['EMP', detail.subscription.EMP]].map(([l, v]) => (
                  <div key={l as string} className="flex items-center justify-between text-xs"><span className="text-muted-foreground">{l}</span><span className="num font-semibold">{(v as number).toFixed(1)}×</span></div>
                ))}
              </div>
              <DialogFooter className="gap-2">
                <Button variant="outline" className="border-white/12 bg-transparent" onClick={() => setDetail(null)}>Close</Button>
                {detail.status === 'OPEN' && <Button className="gradient-primary font-bold text-white" onClick={() => { setDetail(null); setApplyFor(detail); setLots(1) }}>Apply now</Button>}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* apply dialog */}
      <Dialog open={!!applyFor} onOpenChange={o => !o && setApplyFor(null)}>
        <DialogContent className="border-border bg-popover/97 backdrop-blur-xl sm:max-w-sm">
          {applyFor && (
            <>
              <DialogHeader>
                <DialogTitle>Apply — {applyFor.name}</DialogTitle>
                <DialogDescription className="text-xs">Application amount is blocked from your virtual wallet via the funds ledger.</DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Lots (1 lot = {applyFor.lotSize} shares)</Label>
                  <Input type="number" min={1} value={lots} onChange={e => setLots(Math.max(1, Math.floor(Number(e.target.value) || 1)))} className="num border-border bg-muted" />
                </div>
                <div className="space-y-1.5 rounded-xl border border-border bg-black/25 p-3 text-xs">
                  <div className="flex justify-between"><span className="text-muted-foreground">Bid price (cut-off)</span><span className="num font-semibold">₹{applyFor.priceBand[1]}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">Shares</span><span className="num font-semibold">{applyFor.lotSize * lots}</span></div>
                  <div className="flex justify-between border-t border-border pt-1.5"><span className="font-semibold">Application amount</span><span className="num font-bold">₹{formatINR(applyFor.priceBand[1] * applyFor.lotSize * lots)}</span></div>
                </div>
                <p className="text-[10px] text-muted-foreground">Allotment is simulated at close: winners receive listing value, others get a full refund — all through your real ledger.</p>
              </div>
              <DialogFooter className="gap-2">
                <Button variant="outline" className="border-white/12 bg-transparent" onClick={() => setApplyFor(null)}>Cancel</Button>
                <Button className="gradient-primary font-bold text-white" onClick={apply} disabled={busy}>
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
      <p className="text-[10px] text-muted-foreground">{label}</p>
      <p className="num mt-0.5 font-semibold">{v}</p>
    </div>
  )
}
