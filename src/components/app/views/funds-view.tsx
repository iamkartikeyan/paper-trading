'use client'

/** Funds — virtual wallet, add/withdraw demo money, full ledger & transactions. */
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLiveStore } from '@/stores/live-store'
import { AnimatedNumber, PnlText, SkeletonBox, EmptyState } from '../atoms'
import { formatINR, formatDateTimeIST } from '@/lib/format'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { IndianRupee, ArrowDownToLine, ArrowUpFromLine, Landmark, Wallet, ShieldCheck, Receipt } from 'lucide-react'

const QUICK = [10000, 50000, 100000, 500000]

export function FundsView() {
  const qc = useQueryClient()
  const [amount, setAmount] = useState('')
  const totals = useLiveStore(s => s.portfolioTotals)

  const { data: ledger, isLoading } = useQuery({
    queryKey: ['ledger'],
    queryFn: async () => {
      const res = await fetch('/api/portfolio/ledger?pageSize=100')
      if (!res.ok) throw new Error('ledger failed')
      return res.json()
    },
    refetchInterval: 20000,
  })

  const fundsMut = useMutation({
    mutationFn: async (action: 'ADD' | 'WITHDRAW') => {
      const res = await fetch('/api/portfolio/funds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, amount: Number(amount) }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d?.error?.message ?? 'Transaction failed')
      return d
    },
    onSuccess: d => {
      toast.success(d.action === 'ADD' ? `₹${formatINR(Number(d.amount))} added to your virtual wallet` : `₹${formatINR(Number(d.amount))} withdrawn`)
      setAmount('')
      qc.invalidateQueries({ queryKey: ['ledger'] })
    },
    onError: (err: Error) => toast.error(err.message),
  })

  // live portfolio totals stream over the socket and land in the store

  const entries = ledger?.entries ?? []
  const cash = totals ? Number(totals.cash) : null

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">Funds & Transactions</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">Your virtual wallet, deposits, withdrawals and the complete audit trail</p>
      </div>

      {/* summary cards */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="p-5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><Wallet className="h-3.5 w-3.5" /> Available balance</div>
          {cash != null ? <AnimatedNumber value={cash} className="mt-1.5 block font-[family-name:var(--font-display)] text-2xl font-extrabold text-primary" /> : <SkeletonBox className="mt-2 h-8 w-36" />}
          <p className="mt-1 text-[11px] text-muted-foreground">Virtual ₹ · instantly tradeable</p>
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><Landmark className="h-3.5 w-3.5" /> Invested</div>
          {totals ? <AnimatedNumber value={Number(totals.invested)} className="mt-1.5 block font-[family-name:var(--font-display)] text-2xl font-extrabold" /> : <SkeletonBox className="mt-2 h-8 w-36" />}
          <p className="mt-1 text-[11px] text-muted-foreground">Across open holdings</p>
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><Receipt className="h-3.5 w-3.5" /> Total P&L (realized)</div>
          {totals ? <PnlText value={Number(totals.realizedPnl)} className="mt-1.5 block font-[family-name:var(--font-display)] text-2xl font-extrabold" /> : <SkeletonBox className="mt-2 h-8 w-36" />}
          <p className="mt-1 text-[11px] text-muted-foreground">Net of all charges</p>
        </CardContent></Card>
      </div>

      <Tabs defaultValue="transfer">
        <TabsList className="bg-muted/60 p-1">
          <TabsTrigger value="transfer" className="rounded-lg px-4 py-1.5 text-sm data-[state=active]:bg-card">Add / Withdraw</TabsTrigger>
          <TabsTrigger value="ledger" className="rounded-lg px-4 py-1.5 text-sm data-[state=active]:bg-card">Funds Statement</TabsTrigger>
          <TabsTrigger value="methods" className="rounded-lg px-4 py-1.5 text-sm data-[state=active]:bg-card">Payment Methods</TabsTrigger>
        </TabsList>

        {/* ---- transfer ---- */}
        <TabsContent value="transfer" className="mt-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card><CardContent className="space-y-4 p-6">
              <h3 className="font-bold">Transfer virtual funds</h3>
              <div>
                <Label htmlFor="f-amount">Amount (₹)</Label>
                <Input id="f-amount" type="number" value={amount} onChange={e => setAmount(e.target.value)} placeholder="e.g. 100000" className="mt-1.5 text-lg" />
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {QUICK.map(v => (
                    <button key={v} onClick={() => setAmount(String(v))} className="rounded-lg bg-muted px-2.5 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary">
                      +₹{v.toLocaleString('en-IN')}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Button
                  className="gradient-primary h-11 font-bold text-white"
                  disabled={!amount || fundsMut.isPending}
                  onClick={() => fundsMut.mutate('ADD')}
                >
                  <ArrowDownToLine className="mr-1.5 h-4 w-4" /> Add funds
                </Button>
                <Button
                  variant="outline"
                  className="h-11 border-down/40 font-bold text-down hover:bg-down/10"
                  disabled={!amount || fundsMut.isPending}
                  onClick={() => fundsMut.mutate('WITHDRAW')}
                >
                  <ArrowUpFromLine className="mr-1.5 h-4 w-4" /> Withdraw
                </Button>
              </div>
              <p className="rounded-lg bg-amber-500/10 px-3 py-2.5 text-[11px] leading-relaxed text-amber-accent">
                These are <strong>virtual demo funds</strong> for paper trading. No real money, UPI or bank transfers are involved — you can add or withdraw freely to practise position sizing.
              </p>
            </CardContent></Card>
            <Card><CardContent className="p-6">
              <h3 className="flex items-center gap-2 font-bold"><ShieldCheck className="h-4 w-4 text-up" /> How demo funding works</h3>
              <ul className="mt-4 space-y-3 text-sm text-muted-foreground">
                <li className="flex gap-2.5"><IndianRupee className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> Every account starts with ₹10,00,000 virtual capital.</li>
                <li className="flex gap-2.5"><IndianRupee className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> Add up to ₹50,00,000 per transaction to test bigger strategies.</li>
                <li className="flex gap-2.5"><IndianRupee className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> Withdrawals cannot exceed your available cash (margin used by open orders counts).</li>
                <li className="flex gap-2.5"><IndianRupee className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> Every credit and debit is written to the double-entry ledger below.</li>
              </ul>
            </CardContent></Card>
          </div>
        </TabsContent>

        {/* ---- ledger ---- */}
        <TabsContent value="ledger" className="mt-4">
          <div className="glass overflow-hidden rounded-2xl">
            <div className="nice-scroll max-h-[65vh] overflow-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="sticky top-0 bg-card/95 backdrop-blur">
                  <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th className="py-2.5 pl-4 pr-2 font-semibold">Date & time</th>
                    <th className="px-2 py-2.5 font-semibold">Type</th>
                    <th className="px-2 py-2.5 font-semibold">Description</th>
                    <th className="px-2 py-2.5 pr-4 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e: any) => (
                    <tr key={e.id} className="row-hover border-b border-border/60 last:border-0">
                      <td className="num py-2.5 pl-4 pr-2 text-xs text-muted-foreground">{formatDateTimeIST(e.createdAt)}</td>
                      <td className="px-2 py-2.5">
                        <span className={cn('rounded-md px-2 py-0.5 text-[10px] font-bold',
                          e.type === 'CASH_CREDIT' ? 'bg-up/10 text-up' : e.type === 'CASH_DEBIT' ? 'bg-down/10 text-down' : 'bg-muted text-muted-foreground')}>
                          {e.type.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-xs text-muted-foreground">{e.description || e.referenceType}</td>
                      <td className={cn('num px-2 py-2.5 pr-4 text-right font-semibold', e.type === 'CASH_CREDIT' || e.type === 'HOLDING_SELL' ? 'text-up' : 'text-down')}>
                        {e.type === 'CASH_CREDIT' || e.type === 'HOLDING_SELL' ? '+' : '−'}₹{formatINR(Number(e.amount))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {isLoading && <div className="space-y-2 p-4">{Array.from({ length: 6 }).map((_, i) => <SkeletonBox key={i} className="h-10" />)}</div>}
              {!isLoading && entries.length === 0 && (
                <div className="p-6"><EmptyState icon="box" title="No transactions yet" body="Sign-up credit, fills and fund transfers will appear here with full provenance." /></div>
              )}
            </div>
          </div>
        </TabsContent>

        {/* ---- methods ---- */}
        <TabsContent value="methods" className="mt-4">
          <div className="grid gap-4 md:grid-cols-3">
            {[
              { name: 'Virtual Wallet', detail: 'Instant · no fees', icon: Wallet, active: true },
              { name: 'UPI (demo)', detail: 'Simulated instant transfer', icon: IndianRupee, active: false },
              { name: 'Net Banking (demo)', detail: 'Simulated 2-second transfer', icon: Landmark, active: false },
            ].map(m => (
              <Card key={m.name} className={cn(m.active && 'border-primary/50')}>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between">
                    <m.icon className={cn('h-6 w-6', m.active ? 'text-primary' : 'text-muted-foreground')} />
                    {m.active && <span className="rounded-md bg-up/10 px-2 py-0.5 text-[10px] font-bold text-up">ACTIVE</span>}
                  </div>
                  <p className="mt-3 font-bold">{m.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{m.detail}</p>
                </CardContent>
              </Card>
            ))}
          </div>
          <p className="mt-4 text-center text-xs text-muted-foreground">TradeSim Pro is 100% virtual — real payment methods are intentionally not available.</p>
        </TabsContent>
      </Tabs>
    </div>
  )
}
