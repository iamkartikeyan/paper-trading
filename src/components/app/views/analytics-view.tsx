'use client'

/**
 * Analytics & Reports — the trading-desk X-ray:
 *  · realised P&L, win rate, profit factor, expectancy, risk-reward
 *  · daily / monthly P&L bars, performance heatmap
 *  · charges & brokerage breakdown (tax report) with CSV download
 *  · per-symbol performance table
 *  · a trading journal with dated notes that persist on this device
 */
import { useMemo, useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SkeletonBox, EmptyState, PnlText } from '../atoms'
import { prettySymbol, formatINR } from '@/lib/format'
import { navigate } from '@/lib/hash-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { BarChart3, Download, NotebookPen, Loader2, Trash2, Plus, Trophy, Flame, Scale, Target } from 'lucide-react'
import { CompanyLogo } from '../company-logo'

interface Trade { id: string; symbol: string; side: 'BUY' | 'SELL'; quantity: number; price: string | number; charges: string | number; chargesBreakdown: string; realizedPnl: string | number; executedAt: string }

const JOURNAL_KEY = 'ts-journal-v1'
const num = (v: string | number | null | undefined) => Number(v ?? 0)

export function AnalyticsView() {
  const { data: t1, isLoading } = useQuery<{ trades: Trade[]; total: number }>({
    queryKey: ['analytics-trades-1'],
    queryFn: () => api('/api/trades?pageSize=100&page=1'),
  })
  const { data: t2 } = useQuery<{ trades: Trade[]; total: number }>({
    queryKey: ['analytics-trades-2'],
    queryFn: () => api('/api/trades?pageSize=100&page=2'),
  })

  const trades = useMemo(() => {
    const all = [...(t1?.trades ?? []), ...(t2?.trades ?? [])]
    return all.sort((a, b) => new Date(a.executedAt).getTime() - new Date(b.executedAt).getTime())
  }, [t1, t2])

  const stats = useMemo(() => {
    const sells = trades.filter(t => t.side === 'SELL')
    const pnlList = sells.map(t => num(t.realizedPnl)).filter(p => Number.isFinite(p))
    const wins = pnlList.filter(p => p > 0)
    const losses = pnlList.filter(p => p < 0)
    const totalPnl = pnlList.reduce((s, p) => s + p, 0)
    const grossWin = wins.reduce((s, p) => s + p, 0)
    const grossLoss = Math.abs(losses.reduce((s, p) => s + p, 0))
    const charges = trades.reduce((s, t) => s + num(t.charges), 0)
    const turnover = trades.reduce((s, t) => s + num(t.price) * t.quantity, 0)
    return {
      totalTrades: trades.length,
      closedTrades: pnlList.length,
      wins: wins.length,
      losses: losses.length,
      winRate: pnlList.length ? (wins.length / pnlList.length) * 100 : 0,
      totalPnl,
      avgWin: wins.length ? grossWin / wins.length : 0,
      avgLoss: losses.length ? grossLoss / losses.length : 0,
      profitFactor: grossLoss > 0 ? grossWin / grossLoss : wins.length > 0 ? Infinity : 0,
      expectancy: pnlList.length ? totalPnl / pnlList.length : 0,
      riskReward: wins.length && losses.length ? (grossWin / wins.length) / (grossLoss / losses.length) : 0,
      bestTrade: pnlList.length ? Math.max(...pnlList) : 0,
      worstTrade: pnlList.length ? Math.min(...pnlList) : 0,
      charges,
      turnover,
      brokerageBreakdown: chargeSum(trades, 'brokerage'),
      sttBreakdown: chargeSum(trades, 'stt'),
      txnBreakdown: chargeSum(trades, 'txn') + chargeSum(trades, 'sebi') + chargeSum(trades, 'gst'),
      stampBreakdown: chargeSum(trades, 'stamp'),
    }
  }, [trades])

  const daily = useMemo(() => dailyPnl(trades, 14), [trades])
  const monthly = useMemo(() => monthlyPnl(trades, 6), [trades])
  const perSymbol = useMemo(() => bySymbol(trades), [trades])

  const downloadCsv = () => {
    const header = 'Date,Symbol,Side,Qty,Price,Charges,Realised P&L\n'
    const body = trades.map(t => `${new Date(t.executedAt).toISOString()},${t.symbol},${t.side},${t.quantity},${num(t.price).toFixed(2)},${num(t.charges).toFixed(2)},${num(t.realizedPnl).toFixed(2)}`).join('\n')
    const blob = new Blob([header + body], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `tradesim-trade-history-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    toast.success('Trade history CSV downloaded')
  }

  const downloadTaxCsv = () => {
    const header = 'Metric,Amount (INR)\n'
    const body = [
      `Turnover,${stats.turnover.toFixed(2)}`,
      `Brokerage,${stats.brokerageBreakdown.toFixed(2)}`,
      `STT,${stats.sttBreakdown.toFixed(2)}`,
      `Transaction+SEBI+GST,${stats.txnBreakdown.toFixed(2)}`,
      `Stamp duty,${stats.stampBreakdown.toFixed(2)}`,
      `Total charges,${stats.charges.toFixed(2)}`,
      `Realised P&L,${stats.totalPnl.toFixed(2)}`,
    ].join('\n')
    const blob = new Blob([header + body], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `tradesim-tax-pnl-report-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    toast.success('Tax P&L report downloaded')
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
            <BarChart3 className="h-6 w-6 text-primary" /> Analytics & Reports
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Win rate, expectancy, charge reports, heatmap and your trading journal</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="border-border" onClick={downloadCsv} disabled={trades.length === 0}><Download className="mr-1.5 h-4 w-4" /> Trade CSV</Button>
          <Button className="gradient-primary font-bold text-white" onClick={downloadTaxCsv} disabled={trades.length === 0}><Download className="mr-1.5 h-4 w-4" /> Tax P&L report</Button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <SkeletonBox key={i} className="h-24 rounded-xl" />)}</div>
      ) : trades.length === 0 ? (
        <EmptyState icon="chart" title="No trades to analyse yet" body="Place your first trade from Markets or a Watchlist — every fill shows up here with full analytics." action={<Button className="gradient-primary font-bold text-white" onClick={() => navigate('/markets')}>Go to Markets</Button>} />
      ) : (
        <>
          {/* headline stats */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat icon={<Trophy className="h-4 w-4 text-amber-accent" />} label="Realised P&L" value={<PnlText value={stats.totalPnl} format="inr" className="text-xl font-bold" />} sub={`${stats.closedTrades} closed trades`} />
            <Stat icon={<Target className="h-4 w-4 text-primary" />} label="Win rate" value={`${stats.winRate.toFixed(1)}%`} sub={`${stats.wins}W / ${stats.losses}L`} />
            <Stat icon={<Scale className="h-4 w-4 text-primary" />} label="Profit factor" value={stats.profitFactor === Infinity ? '∞' : stats.profitFactor.toFixed(2)} sub={`avg win ₹${formatINR(stats.avgWin)} vs loss ₹${formatINR(stats.avgLoss)}`} />
            <Stat icon={<Flame className="h-4 w-4 text-down" />} label="Risk : Reward" value={stats.riskReward ? `1 : ${stats.riskReward.toFixed(2)}` : '—'} sub={`expectancy ₹${stats.expectancy.toFixed(0)}/trade`} />
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Best trade" value={<PnlText value={stats.bestTrade} format="inr" />} />
            <Stat label="Worst trade" value={<PnlText value={stats.worstTrade} format="inr" />} />
            <Stat label="Turnover" value={`₹${formatINR(stats.turnover)}`} sub={`${stats.totalTrades} executions`} />
            <Stat label="Total charges" value={`₹${stats.charges.toFixed(0)}`} sub="brokerage + statutory" />
          </div>

          <Tabs defaultValue="daily">
            <TabsList className="glass rounded-xl p-1">
              <TabsTrigger value="daily" className="rounded-lg px-3 py-1.5 text-xs">P&L Reports</TabsTrigger>
              <TabsTrigger value="charges" className="rounded-lg px-3 py-1.5 text-xs">Charges & Tax</TabsTrigger>
              <TabsTrigger value="stocks" className="rounded-lg px-3 py-1.5 text-xs">By Stock</TabsTrigger>
              <TabsTrigger value="journal" className="rounded-lg px-3 py-1.5 text-xs"><NotebookPen className="mr-1 inline h-3 w-3" /> Journal</TabsTrigger>
            </TabsList>

            <TabsContent value="daily" className="mt-4 space-y-4">
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="glass rounded-2xl p-4">
                  <h3 className="mb-3 text-sm font-bold">Daily realised P&L (last 14 sessions)</h3>
                  <BarChart data={daily.map(d => ({ label: d.label, value: d.pnl }))} />
                </div>
                <div className="glass rounded-2xl p-4">
                  <h3 className="mb-3 text-sm font-bold">Monthly realised P&L</h3>
                  <BarChart data={monthly.map(m => ({ label: m.label, value: m.pnl }))} large />
                </div>
              </div>
              <div className="glass rounded-2xl p-4">
                <h3 className="mb-3 text-sm font-bold">Performance heatmap (last 10 weeks)</h3>
                <Heatmap daily={dailyByDate(trades)} />
              </div>
            </TabsContent>

            <TabsContent value="charges" className="mt-4">
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="glass rounded-2xl p-4">
                  <h3 className="mb-3 text-sm font-bold">Charges breakdown</h3>
                  <div className="space-y-2.5">
                    <ChargeRow label="Brokerage" value={stats.brokerageBreakdown} total={stats.charges} cls="bg-primary" />
                    <ChargeRow label="STT (securities transaction tax)" value={stats.sttBreakdown} total={stats.charges} cls="bg-up" />
                    <ChargeRow label="Exchange txn + SEBI + GST" value={stats.txnBreakdown} total={stats.charges} cls="bg-amber-400" />
                    <ChargeRow label="Stamp duty" value={stats.stampBreakdown} total={stats.charges} cls="bg-sky-400" />
                    <div className="flex justify-between border-t border-border pt-2.5 text-sm font-bold">
                      <span>Total statutory charges</span><span className="num">₹{stats.charges.toFixed(2)}</span>
                    </div>
                  </div>
                </div>
                <div className="glass rounded-2xl p-4">
                  <h3 className="mb-3 text-sm font-bold">Tax P&L summary (this account)</h3>
                  <div className="space-y-2 text-sm">
                    <SumRow label="Gross turnover" value={`₹${formatINR(stats.turnover)}`} />
                    <SumRow label="Realised P&L (trading)" value={stats.totalPnl} pnl />
                    <SumRow label="Speculative business income" value={stats.totalPnl} pnl />
                    <SumRow label="Total expenses (charges)" value={-stats.charges} pnl />
                    <div className="flex justify-between border-t border-border pt-2 font-bold">
                      <span>Net taxable P&L</span><PnlText value={stats.totalPnl - stats.charges} format="inr" />
                    </div>
                  </div>
                  <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">Educational estimate for your virtual account — consult a tax professional for real filings. Download the CSV for records.</p>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="stocks" className="mt-4">
              <div className="glass overflow-hidden rounded-2xl">
                <table className="w-full min-w-[560px] text-sm">
                  <thead><tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th className="py-2.5 pl-4 pr-2 font-semibold">Stock</th>
                    <th className="px-2 py-2.5 text-right font-semibold">Trades</th>
                    <th className="px-2 py-2.5 text-right font-semibold">Bought</th>
                    <th className="px-2 py-2.5 text-right font-semibold">Sold</th>
                    <th className="px-2 py-2.5 text-right font-semibold">Charges</th>
                    <th className="py-2.5 pr-4 text-right font-semibold">Realised P&L</th>
                  </tr></thead>
                  <tbody>
                    {perSymbol.map(s => (
                      <tr key={s.symbol} className="row-hover cursor-pointer border-b border-border/60 last:border-0" onClick={() => navigate(`/stock/${encodeURIComponent(s.symbol)}`)}>
                        <td className="py-2.5 pl-4 pr-2">
                          <div className="flex items-center gap-2.5">
                            <CompanyLogo symbol={s.symbol} name={s.symbol} size={26} />
                            <p className="font-semibold">{prettySymbol(s.symbol)}</p>
                          </div>
                        </td>
                        <td className="num px-2 py-2.5 text-right text-xs">{s.trades}</td>
                        <td className="num px-2 py-2.5 text-right text-xs text-muted-foreground">₹{formatINR(s.bought)}</td>
                        <td className="num px-2 py-2.5 text-right text-xs text-muted-foreground">₹{formatINR(s.sold)}</td>
                        <td className="num px-2 py-2.5 text-right text-xs text-muted-foreground">₹{s.charges.toFixed(0)}</td>
                        <td className="py-2.5 pr-4 text-right"><PnlText value={s.pnl} format="inr" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </TabsContent>

            <TabsContent value="journal" className="mt-4">
              <Journal />
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  )
}

function chargeSum(trades: Trade[], key: string): number {
  let sum = 0
  for (const t of trades) {
    try {
      const b = JSON.parse(t.chargesBreakdown ?? '{}')
      sum += Number(b[key] ?? 0)
    } catch { /* skip */ }
  }
  return sum
}

function dailyPnl(trades: Trade[], days: number): Array<{ label: string; pnl: number }> {
  const map = new Map<string, number>()
  for (const t of trades) {
    const key = new Date(t.executedAt).toISOString().slice(0, 10)
    if (t.side === 'SELL') map.set(key, (map.get(key) ?? 0) + num(t.realizedPnl))
    map.set(key, (map.get(key) ?? 0))
  }
  const out: Array<{ label: string; pnl: number }> = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000)
    const key = d.toISOString().slice(0, 10)
    out.push({ label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }), pnl: Math.round((map.get(key) ?? 0) * 100) / 100 })
  }
  return out
}

function dailyByDate(trades: Trade[]): Map<string, number> {
  const map = new Map<string, number>()
  for (const t of trades) {
    const key = new Date(t.executedAt).toISOString().slice(0, 10)
    if (t.side === 'SELL') map.set(key, (map.get(key) ?? 0) + num(t.realizedPnl))
  }
  return map
}

function monthlyPnl(trades: Trade[], months: number): Array<{ label: string; pnl: number }> {
  const map = new Map<string, number>()
  for (const t of trades) {
    const key = new Date(t.executedAt).toISOString().slice(0, 7)
    if (t.side === 'SELL') map.set(key, (map.get(key) ?? 0) + num(t.realizedPnl))
  }
  const out: Array<{ label: string; pnl: number }> = []
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date()
    d.setMonth(d.getMonth() - i)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    out.push({ label: d.toLocaleDateString('en-IN', { month: 'short' }), pnl: Math.round((map.get(key) ?? 0) * 100) / 100 })
  }
  return out
}

function bySymbol(trades: Trade[]) {
  const map = new Map<string, { symbol: string; trades: number; bought: number; sold: number; charges: number; pnl: number }>()
  for (const t of trades) {
    const e = map.get(t.symbol) ?? { symbol: t.symbol, trades: 0, bought: 0, sold: 0, charges: 0, pnl: 0 }
    e.trades++
    const v = num(t.price) * t.quantity
    if (t.side === 'BUY') e.bought += v; else e.sold += v
    e.charges += num(t.charges)
    e.pnl += num(t.realizedPnl)
    map.set(t.symbol, e)
  }
  return [...map.values()].sort((a, b) => b.pnl - a.pnl)
}

// ---------------- journal ----------------

function Journal() {
  const [entries, setEntries] = useState<Array<{ id: string; date: string; note: string; mood: string }>>(() => {
    if (typeof window === 'undefined') return []
    try { return JSON.parse(window.localStorage.getItem(JOURNAL_KEY) ?? '[]') } catch { return [] }
  })
  const [note, setNote] = useState('')
  const [mood, setMood] = useState('calm')
  const [saving, setSaving] = useState(false)

  useEffect(() => { window.localStorage.setItem(JOURNAL_KEY, JSON.stringify(entries)) }, [entries])

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <div className="space-y-3">
        <div className="glass rounded-2xl p-4">
          <h3 className="mb-2 text-sm font-bold">New journal note</h3>
          <textarea
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder="What worked today? What didn't? Note setups, emotions, mistakes and lessons — the journal is where traders compound."
            rows={4}
            className="w-full resize-none rounded-xl border border-border bg-muted p-3 text-sm outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-primary/40"
          />
          <div className="mt-2 flex items-center justify-between">
            <div className="flex gap-1.5">
              {['calm', 'confident', 'greedy', 'fearful', 'disciplined'].map(m => (
                <button key={m} onClick={() => setMood(m)} className={cn('rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors', mood === m ? 'bg-primary/15 text-primary ring-1 ring-primary/30' : 'text-muted-foreground hover:bg-muted')}>{m}</button>
              ))}
            </div>
            <Button
              size="sm"
              className="gradient-primary font-bold text-white"
              disabled={!note.trim() || saving}
              onClick={() => {
                setSaving(true)
                const e = { id: `j-${Date.now()}`, date: new Date().toISOString(), note: note.trim(), mood }
                setEntries([e, ...entries])
                setNote('')
                setSaving(false)
                toast.success('Journal note saved')
              }}
            >
              {saving ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1 h-3.5 w-3.5" />} Save note
            </Button>
          </div>
        </div>

        {entries.length === 0 ? (
          <EmptyState icon="box" title="Journal is empty" body="Great traders journal every session. Your notes persist privately on this device." />
        ) : (
          entries.map(e => (
            <div key={e.id} className="glass rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-muted-foreground">{new Date(e.date).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · <span className="text-primary">{e.mood}</span></p>
                <button onClick={() => setEntries(entries.filter(x => x.id !== e.id))} className="text-muted-foreground hover:text-down" aria-label="delete note"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed">{e.note}</p>
            </div>
          ))
        )}
      </div>

      <div className="glass h-fit rounded-2xl p-4">
        <h3 className="mb-3 text-sm font-bold">Journaling playbook</h3>
        <ul className="space-y-2.5 text-xs leading-relaxed text-muted-foreground">
          <li><b className="text-foreground">Pre-market:</b> write the plan — levels, bias, the one trade you want.</li>
          <li><b className="text-foreground">Post-trade:</b> log entry, exit, and whether you followed the plan.</li>
          <li><b className="text-foreground">Emotions:</b> tag the mood. Greed and fear are measurable, trackable risks.</li>
          <li><b className="text-foreground">Weekly review:</b> re-read tags — patterns show up faster than in your P&L.</li>
        </ul>
      </div>
    </div>
  )
}

// ---------------- primitives ----------------

function Stat({ icon, label, value, sub }: { icon?: React.ReactNode; label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="glass rounded-2xl p-4">
      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">{icon} {label}</p>
      <div className="mt-1">{value}</div>
      {sub && <p className="mt-0.5 text-[10px] text-muted-foreground">{sub}</p>}
    </div>
  )
}

function BarChart({ data, large }: { data: Array<{ label: string; value: number }>; large?: boolean }) {
  const max = Math.max(...data.map(d => Math.abs(d.value)), 1)
  return (
    <div className={cn('flex items-end gap-1', large ? 'h-44' : 'h-40')}>
      {data.map((d, i) => {
        const h = (Math.abs(d.value) / max) * 100
        const up = d.value >= 0
        return (
          <div key={i} className="group flex flex-1 flex-col items-center justify-end gap-1" title={`${d.label}: ₹${d.value}`}>
            <div className={cn('w-full rounded-t transition-all group-hover:brightness-125', up ? 'bg-up/80' : 'bg-down/80')} style={{ height: `${Math.max(2, h * 0.72)}%` }} />
            <span className="text-[8px] text-muted-foreground">{d.label.split(' ')[0]}</span>
          </div>
        )
      })}
    </div>
  )
}

function Heatmap({ daily }: { daily: Map<string, number> }) {
  const weeks: Array<Array<{ date: string; pnl: number } | null>> = []
  let week: Array<{ date: string; pnl: number } | null> = []
  for (let i = 69; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000)
    const key = d.toISOString().slice(0, 10)
    const pnl = daily.get(key)
    week.push({ date: key, pnl: pnl ?? 0 })
    if (week.length === 7) { weeks.push(week); week = [] }
  }
  if (week.length) weeks.push(week)
  const maxAbs = Math.max(...[...daily.values()].map(Math.abs), 1)
  return (
    <div className="flex gap-1 overflow-x-auto pb-1">
      {weeks.map((w, wi) => (
        <div key={wi} className="flex flex-col gap-1">
          {w.map((d, di) => (
            <div
              key={di}
              title={`${d?.date}: ₹${d?.pnl ?? 0}`}
              className={cn('h-3.5 w-3.5 rounded-sm', (d?.pnl ?? 0) === 0 ? 'bg-muted' : d!.pnl > 0 ? 'bg-up' : 'bg-down')}
              style={{ opacity: (d?.pnl ?? 0) === 0 ? 0.5 : Math.max(0.3, Math.abs(d!.pnl) / maxAbs) }}
            />
          ))}
        </div>
      ))}
    </div>
  )
}

function ChargeRow({ label, value, total, cls }: { label: string; value: number; total: number; cls: string }) {
  const pct = total > 0 ? (value / total) * 100 : 0
  return (
    <div>
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="num font-semibold">₹{value.toFixed(2)}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full', cls)} style={{ width: `${Math.max(2, pct)}%` }} />
      </div>
    </div>
  )
}

function SumRow({ label, value, pnl }: { label: string; value: number; pnl?: boolean }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      {pnl ? <PnlText value={value} format="inr" /> : <span className="num font-semibold">{value}</span>}
    </div>
  )
}
