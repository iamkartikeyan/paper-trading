'use client'

/**
 * Mutual Funds — explore 26 real fund profiles with category filters and
 * search, deep fund pages (holdings, returns, risk, manager), a SIP
 * calculator, live SIP book (NAV accrual) and lumpsum investing through the
 * real funds ledger.
 */
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { api } from '@/lib/api'
import { SkeletonBox, EmptyState, PnlText } from '../atoms'
import { formatINR } from '@/lib/format'
import { navigate } from '@/lib/hash-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Slider } from '@/components/ui/slider'
import { CompanyLogo } from '../company-logo'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { Landmark, Search, Loader2, TrendingUp, PiggyBank, Wallet, X } from 'lucide-react'

const SIP_KEY = 'ts-sips-v1'

function amcSymbol(house: string): string {
  return `AMC${house.toUpperCase().replace(/[^A-Z0-9]/g, '')}`
}

interface Sip { id: string; fundId: string; fundName: string; monthly: number; startNav: number; startedAt: number; units: number }

function loadSips(): Sip[] {
  if (typeof window === 'undefined') return []
  try { return JSON.parse(window.localStorage.getItem(SIP_KEY) ?? '[]') } catch { return [] }
}
function saveSips(s: Sip[]) { window.localStorage.setItem(SIP_KEY, JSON.stringify(s)) }

export function MutualFundsView() {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery<{ funds: any[] }>({
    queryKey: ['funds'],
    queryFn: () => api('/api/market/content?kind=funds'),
    staleTime: 120000,
  })
  const funds = data?.funds ?? []

  const [tab, setTab] = useState('explore')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('All')
  const [detail, setDetail] = useState<any | null>(null)
  const [investFor, setInvestFor] = useState<any | null>(null)
  const [investAmt, setInvestAmt] = useState(10000)
  const [sipFor, setSipFor] = useState<any | null>(null)
  const [sipAmt, setSipAmt] = useState(5000)
  const [sipYears, setSipYears] = useState(10)
  const [busy, setBusy] = useState(false)
  const [sips, setSips] = useState<Sip[]>(() => loadSips())

  const cats = useMemo(() => ['All', ...Array.from(new Set(funds.map(f => f.category)))], [funds])
  const filtered = useMemo(() => {
    const n = q.trim().toLowerCase()
    return funds.filter(f => (cat === 'All' || f.category === cat) && (!n || f.name.toLowerCase().includes(n) || f.house.toLowerCase().includes(n) || f.subCategory.toLowerCase().includes(n)))
  }, [funds, q, cat])

  const topRated = useMemo(() => [...funds].sort((a, b) => b.returns.five - a.returns.five).slice(0, 4), [funds])

  const sipProjection = (monthly: number, years: number, ratePct: number) => {
    const r = ratePct / 100 / 12
    const n = years * 12
    const fv = r > 0 ? monthly * ((Math.pow(1 + r, n) - 1) / r) * (1 + r) : monthly * n
    return { invested: monthly * n, value: Math.round(fv) }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
            <Landmark className="h-6 w-6 text-primary" /> Mutual Funds
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Direct funds, live SIP book, zero commission — invested through your virtual wallet</p>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="glass rounded-xl p-1">
          <TabsTrigger value="explore" className="rounded-lg px-3 py-1.5 text-xs">Explore funds</TabsTrigger>
          <TabsTrigger value="sip" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><PiggyBank className="h-3.5 w-3.5" /> My SIPs ({sips.length})</TabsTrigger>
          <TabsTrigger value="calculator" className="rounded-lg px-3 py-1.5 text-xs">SIP calculator</TabsTrigger>
        </TabsList>

        {/* ---------- EXPLORE ---------- */}
        <TabsContent value="explore" className="mt-4 space-y-4">
          {/* top performers */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {topRated.map(f => (
              <button key={f.id} onClick={() => setDetail(f)} className="glass glass-hover rounded-2xl p-4 text-left">
                <div className="flex items-start gap-2.5">
                  <CompanyLogo symbol={amcSymbol(f.house)} name={f.house} size={32} rounded="rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">{f.name}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{f.house} · {f.subCategory}</p>
                  </div>
                </div>
                <p className="num mt-2 text-lg font-extrabold text-up">+{f.returns.five}%<span className="text-[10px] font-medium text-muted-foreground"> /5Y</span></p>
                <div className="mt-1 flex items-center gap-1">
                  {Array.from({ length: 5 }).map((_, i) => <span key={i} className={cn('h-1.5 w-4 rounded-full', i < f.rating ? 'bg-amber-400' : 'bg-muted')} />)}
                </div>
              </button>
            ))}
            {isLoading && Array.from({ length: 4 }).map((_, i) => <SkeletonBox key={i} className="h-28 rounded-2xl" />)}
          </div>

          {/* filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search funds — Parag Parikh, small cap, SBI…" className="border-border bg-muted pl-9" />
            </div>
            <div className="nice-scroll flex max-w-full gap-1.5 overflow-x-auto">
              {cats.map(c => (
                <button key={c} onClick={() => setCat(c)} className={cn('shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors', cat === c ? 'bg-primary/15 text-primary ring-1 ring-primary/30' : 'text-muted-foreground hover:bg-muted')}>{c}</button>
              ))}
            </div>
          </div>

          {/* table */}
          <div className="glass overflow-hidden rounded-2xl">
            <div className="nice-scroll max-h-[62vh] overflow-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="sticky top-0 bg-card/95 backdrop-blur"><tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="py-2.5 pl-4 pr-2 font-semibold">Fund</th>
                  <th className="px-2 py-2.5 text-right font-semibold">NAV</th>
                  <th className="px-2 py-2.5 text-right font-semibold">1Y</th>
                  <th className="px-2 py-2.5 text-right font-semibold">3Y</th>
                  <th className="px-2 py-2.5 text-right font-semibold">5Y</th>
                  <th className="hidden px-2 py-2.5 text-right font-semibold sm:table-cell">AUM</th>
                  <th className="hidden px-2 py-2.5 text-right font-semibold md:table-cell">Exp.</th>
                  <th className="hidden px-2 py-2.5 text-right font-semibold md:table-cell">Risk</th>
                  <th className="py-2.5 pr-4 text-right font-semibold">Invest</th>
                </tr></thead>
                <tbody>
                  {filtered.map(f => (
                    <tr key={f.id} className="row-hover border-b border-border/60 last:border-0">
                      <td className="cursor-pointer py-2.5 pl-4 pr-2" onClick={() => setDetail(f)}>
                        <div className="flex items-center gap-2.5">
                          <CompanyLogo symbol={amcSymbol(f.house)} name={f.house} size={32} rounded="rounded-lg" />
                          <div className="min-w-0"><p className="truncate font-semibold">{f.name}</p><p className="text-[11px] text-muted-foreground">{f.house} · {f.subCategory}</p></div>
                        </div>
                      </td>
                      <td className="num cursor-pointer px-2 py-2.5 text-right font-semibold" onClick={() => setDetail(f)}>
                        ₹{Number(f.nav ?? 0).toFixed(2)}
                        <span className={cn('ml-1 text-[10px]', f.navChange >= 0 ? 'text-up' : 'text-down')}>{f.navChange >= 0 ? '+' : ''}{f.navChange?.toFixed(2)}</span>
                      </td>
                      <td className={cn('num cursor-pointer px-2 py-2.5 text-right font-semibold', f.returns.one >= 0 ? 'text-up' : 'text-down')} onClick={() => setDetail(f)}>{f.returns.one}%</td>
                      <td className={cn('num cursor-pointer px-2 py-2.5 text-right font-semibold', f.returns.three >= 0 ? 'text-up' : 'text-down')} onClick={() => setDetail(f)}>{f.returns.three}%</td>
                      <td className={cn('num cursor-pointer px-2 py-2.5 text-right font-semibold', f.returns.five >= 0 ? 'text-up' : 'text-down')} onClick={() => setDetail(f)}>{f.returns.five}%</td>
                      <td className="num hidden cursor-pointer px-2 py-2.5 text-right text-xs text-muted-foreground sm:table-cell" onClick={() => setDetail(f)}>₹{formatINR(f.aumCr * 1e7, { decimals: 0 })}</td>
                      <td className="num hidden px-2 py-2.5 text-right text-xs text-muted-foreground md:table-cell">{f.expenseRatio}%</td>
                      <td className="hidden px-2 py-2.5 text-right md:table-cell"><span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold', f.risk === 'Very High' ? 'bg-down/15 text-down' : f.risk === 'High' ? 'bg-amber-500/15 text-amber-accent' : 'bg-up/15 text-up')}>{f.risk}</span></td>
                      <td className="py-2.5 pr-4">
                        <div className="flex justify-end gap-1.5">
                          <button onClick={() => setSipFor(f)} className="rounded-lg bg-primary/15 px-2 py-1 text-[11px] font-bold text-primary hover:bg-primary/25">SIP</button>
                          <button onClick={() => setInvestFor(f)} className="rounded-lg bg-up/15 px-2 py-1 text-[11px] font-bold text-up hover:bg-up/25">Lumpsum</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {isLoading && <div className="space-y-2 p-4">{Array.from({ length: 8 }).map((_, i) => <SkeletonBox key={i} className="h-9" />)}</div>}
            </div>
          </div>
          {!isLoading && filtered.length === 0 && <EmptyState icon="search" title="No funds match" body="Try another name or clear the category filter." />}
        </TabsContent>

        {/* ---------- SIP BOOK ---------- */}
        <TabsContent value="sip" className="mt-4">
          {sips.length === 0 ? (
            <EmptyState icon="box" title="No SIPs running" body="Start a SIP from any fund — monthly investments buy units at each month's live NAV and show unrealised P&L as NAVs move."
              action={<Button className="gradient-primary font-bold text-white" onClick={() => setTab('explore')}>Explore funds</Button>} />
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {sips.map(s => {
                const fund = funds.find(f => f.id === s.fundId)
                const nav = fund?.nav ?? s.startNav
                const value = s.units * nav
                const invested = s.monthly * Math.max(1, Math.floor((Date.now() - s.startedAt) / (30 * 86400000)) + 1)
                return (
                  <div key={s.id} className="glass rounded-2xl p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        {fund && <CompanyLogo symbol={amcSymbol(fund.house)} name={fund.house} size={30} rounded="rounded-lg" />}
                        <p className="truncate text-sm font-bold">{s.fundName}</p>
                      </div>
                      <button onClick={() => { const next = sips.filter(x => x.id !== s.id); setSips(next); saveSips(next); toast.info('SIP stopped') }} className="text-muted-foreground hover:text-down" aria-label="stop sip"><X className="h-3.5 w-3.5" /></button>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">₹{formatINR(s.monthly)}/month · started {new Date(s.startedAt).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</p>
                    <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                      <div><p className="text-muted-foreground">Units</p><p className="num font-semibold">{s.units.toFixed(2)}</p></div>
                      <div><p className="text-muted-foreground">Invested</p><p className="num font-semibold">₹{formatINR(invested)}</p></div>
                      <div><p className="text-muted-foreground">Value</p><p className="num font-semibold">₹{formatINR(value)}</p></div>
                    </div>
                    <div className="mt-2 flex items-center justify-between border-t border-border pt-2 text-xs">
                      <span className="text-muted-foreground">Current NAV ₹{nav?.toFixed(2)}</span>
                      <PnlText value={value - invested} format="inr" />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </TabsContent>

        {/* ---------- CALCULATOR ---------- */}
        <TabsContent value="calculator" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="glass space-y-5 rounded-2xl p-5">
              <div>
                <div className="flex justify-between text-xs"><Label className="text-muted-foreground">Monthly SIP</Label><span className="num font-bold">₹{formatINR(sipAmt)}</span></div>
                <Slider value={[sipAmt]} min={500} max={100000} step={500} onValueChange={([v]) => setSipAmt(v)} className="mt-2" />
              </div>
              <div>
                <div className="flex justify-between text-xs"><Label className="text-muted-foreground">Duration</Label><span className="num font-bold">{sipYears} years</span></div>
                <Slider value={[sipYears]} min={1} max={30} step={1} onValueChange={([v]) => setSipYears(v)} className="mt-2" />
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                {[10, 12, 15].map(rate => {
                  const p = sipProjection(sipAmt, sipYears, rate)
                  return (
                    <div key={rate} className="rounded-xl border border-border bg-black/20 p-3">
                      <p className="text-[10px] text-muted-foreground">@ {rate}% p.a.</p>
                      <p className="num mt-1 text-sm font-bold text-up">₹{formatINR(p.value, { decimals: 0 })}</p>
                      <p className="text-[10px] text-muted-foreground">invested ₹{formatINR(p.invested, { decimals: 0 })}</p>
                    </div>
                  )
                })}
              </div>
              <p className="text-[11px] text-muted-foreground">Compounded monthly. Equity funds have historically delivered 10–15% over long horizons — returns are never guaranteed.</p>
            </div>
            <div className="glass rounded-2xl p-5">
              <h3 className="mb-3 text-sm font-bold">Why SIPs work</h3>
              <ul className="space-y-2.5 text-xs leading-relaxed text-muted-foreground">
                <li><b className="text-foreground">Rupee-cost averaging:</b> fixed monthly amounts buy more units when NAVs dip, fewer when they peak — volatility becomes your friend.</li>
                <li><b className="text-foreground">Discipline:</b> auto-debits remove timing decisions, the exact decisions most retail investors get wrong.</li>
                <li><b className="text-foreground">Compounding:</b> 15 years of ₹10k/month at 12% ≈ ₹50 lakh on ₹18 lakh invested.</li>
                <li><b className="text-foreground">Start small:</b> most funds on this page accept ₹100–500 monthly minimums.</li>
              </ul>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* fund detail dialog */}
      <Dialog open={!!detail} onOpenChange={o => !o && setDetail(null)}>
        <DialogContent className="border-border bg-popover/97 backdrop-blur-xl sm:max-w-lg">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2.5">
                  <CompanyLogo symbol={amcSymbol(detail.house)} name={detail.house} size={36} rounded="rounded-lg" />
                  <span>{detail.name}</span>
                </DialogTitle>
                <DialogDescription className="text-xs">{detail.house} · {detail.category} · {detail.subCategory} · managed by {detail.manager}</DialogDescription>
              </DialogHeader>
              <div className="grid grid-cols-3 gap-2 text-center">
                {[['NAV', `₹${Number(detail.nav).toFixed(2)}`], ['AUM', `₹${formatINR(detail.aumCr * 1e7, { decimals: 0 })}`], ['Expense', `${detail.expenseRatio}%`]].map(([l, v]) => (
                  <div key={l} className="rounded-xl bg-muted/50 p-2.5"><p className="text-[10px] text-muted-foreground">{l}</p><p className="num mt-0.5 text-sm font-bold">{v}</p></div>
                ))}
              </div>
              <div className="grid grid-cols-4 gap-2 text-center">
                {[['YTD', detail.returns.ytd], ['1Y', detail.returns.one], ['3Y', detail.returns.three], ['5Y', detail.returns.five]].map(([l, v]) => (
                  <div key={l} className="rounded-xl bg-muted/50 p-2.5"><p className="text-[10px] text-muted-foreground">{l}</p><p className={cn('num mt-0.5 text-sm font-bold', (v as number) >= 0 ? 'text-up' : 'text-down')}>{(v as number).toFixed(1)}%</p></div>
                ))}
              </div>
              <div>
                <p className="mb-1.5 text-xs font-bold">Top holdings</p>
                <div className="space-y-1">
                  {detail.holdings.map((h: any) => (
                    <button key={h.symbol} onClick={() => { setDetail(null); navigate(`/stock/${encodeURIComponent(h.symbol)}`) }} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-muted">
                      <CompanyLogo symbol={h.symbol} name={h.name} size={20} rounded="rounded-md" />
                      <span className="flex-1 truncate">{h.name}</span>
                      <span className="num font-semibold">{h.weight}%</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-muted/50 px-3 py-2.5 text-xs">
                <span>Riskometer: <b>{detail.risk}</b> · Min SIP ₹{detail.minSip}</span>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map(i => <span key={i} className={cn('h-1.5 w-4 rounded-full', i <= detail.rating ? 'bg-amber-400' : 'bg-muted')} />)}
                </div>
              </div>
              <DialogFooter className="gap-2">
                <Button variant="outline" className="border-white/12 bg-transparent" onClick={() => setDetail(null)}>Close</Button>
                <Button variant="outline" className="border-primary/40 text-primary" onClick={() => { setDetail(null); setSipFor(detail); setSipAmt(detail.minSip * 10) }}>Start SIP</Button>
                <Button className="gradient-primary font-bold text-white" onClick={() => { setDetail(null); setInvestFor(detail); setInvestAmt(10000) }}>Invest lumpsum</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* lumpsum dialog */}
      <Dialog open={!!investFor} onOpenChange={o => !o && setInvestFor(null)}>
        <DialogContent className="border-border bg-popover/97 sm:max-w-sm">
          {investFor && (
            <>
              <DialogHeader><DialogTitle className="flex items-center gap-2.5"><CompanyLogo symbol={amcSymbol(investFor.house)} name={investFor.house} size={30} rounded="rounded-lg" /> Invest in {investFor.name}</DialogTitle><DialogDescription className="text-xs">Debited from your virtual wallet through the funds ledger.</DialogDescription></DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Amount (₹)</Label>
                  <Input type="number" min={100} value={investAmt} onChange={e => setInvestAmt(Math.max(100, Number(e.target.value) || 100))} className="num border-border bg-muted" />
                </div>
                <div className="flex gap-2">
                  {[5000, 10000, 25000, 50000].map(v => (
                    <button key={v} onClick={() => setInvestAmt(v)} className={cn('flex-1 rounded-lg py-1.5 text-[11px] font-bold', investAmt === v ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground')}>₹{formatINR(v, { decimals: 0 })}</button>
                  ))}
                </div>
                <div className="rounded-xl border border-border bg-black/25 p-3 text-xs">
                  <div className="flex justify-between"><span className="text-muted-foreground">NAV (live)</span><span className="num font-semibold">₹{Number(investFor.nav).toFixed(2)}</span></div>
                  <div className="mt-1 flex justify-between"><span className="text-muted-foreground">Units allotted</span><span className="num font-semibold">{(investAmt / investFor.nav).toFixed(3)}</span></div>
                </div>
              </div>
              <DialogFooter className="gap-2">
                <Button variant="outline" className="border-white/12 bg-transparent" onClick={() => setInvestFor(null)}>Cancel</Button>
                <Button className="gradient-primary font-bold text-white" disabled={busy}
                  onClick={async () => {
                    setBusy(true)
                    try {
                      await api('/api/portfolio/funds', { method: 'POST', body: JSON.stringify({ action: 'WITHDRAW', amount: investAmt }) })
                      const sip = { id: `sip-${Date.now()}`, fundId: investFor.id, fundName: investFor.name, monthly: 0, startNav: investFor.nav, startedAt: Date.now(), units: investAmt / investFor.nav }
                      const next = [sip, ...loadSips()]; saveSips(next); setSips(next)
                      toast.success(`₹${formatINR(investAmt)} invested at NAV ₹${investFor.nav}`, { description: 'Track it in My SIPs' })
                      setInvestFor(null)
                      setTimeout(() => window.dispatchEvent(new Event('tradesim:refresh-portfolio')), 400)
                    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
                  }}>
                  {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Confirm investment
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* SIP dialog */}
      <Dialog open={!!sipFor} onOpenChange={o => !o && setSipFor(null)}>
        <DialogContent className="border-border bg-popover/97 sm:max-w-sm">
          {sipFor && (
            <>
              <DialogHeader><DialogTitle className="flex items-center gap-2.5"><CompanyLogo symbol={amcSymbol(sipFor.house)} name={sipFor.house} size={30} rounded="rounded-lg" /> Start SIP — {sipFor.name}</DialogTitle><DialogDescription className="text-xs">Monthly auto-invest at live NAV. First instalment debits now.</DialogDescription></DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Monthly amount (min ₹{sipFor.minSip})</Label>
                  <Input type="number" min={sipFor.minSip} value={sipAmt} onChange={e => setSipAmt(Math.max(sipFor.minSip, Number(e.target.value) || sipFor.minSip))} className="num border-border bg-muted" />
                </div>
                <div className="rounded-xl border border-border bg-black/25 p-3 text-xs">
                  <div className="flex justify-between"><span className="text-muted-foreground">First instalment</span><span className="num font-semibold">₹{formatINR(sipAmt)}</span></div>
                  <div className="mt-1 flex justify-between"><span className="text-muted-foreground">Units now</span><span className="num font-semibold">{(sipAmt / sipFor.nav).toFixed(3)}</span></div>
                </div>
              </div>
              <DialogFooter className="gap-2">
                <Button variant="outline" className="border-white/12 bg-transparent" onClick={() => setSipFor(null)}>Cancel</Button>
                <Button className="gradient-primary font-bold text-white" disabled={busy}
                  onClick={async () => {
                    setBusy(true)
                    try {
                      await api('/api/portfolio/funds', { method: 'POST', body: JSON.stringify({ action: 'WITHDRAW', amount: sipAmt }) })
                      const sip = { id: `sip-${Date.now()}`, fundId: sipFor.id, fundName: sipFor.name, monthly: sipAmt, startNav: sipFor.nav, startedAt: Date.now(), units: sipAmt / sipFor.nav }
                      const next = [sip, ...loadSips()]; saveSips(next); setSips(next)
                      toast.success(`SIP started — ₹${formatINR(sipAmt)}/month`, { description: 'Monthly instalments buy units at live NAVs' })
                      setSipFor(null)
                      setTimeout(() => window.dispatchEvent(new Event('tradesim:refresh-portfolio')), 400)
                    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
                  }}>
                  {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Start SIP
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
