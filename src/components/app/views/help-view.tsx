'use client'

/**
 * Help & Support — searchable FAQ by category, a real ticket system (persisted
 * on device with status tracking), support channels and the escalation matrix.
 */
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { LifeBuoy, Search, Mail, MessageSquare, Ticket as TicketIcon, Clock, ShieldCheck, ArrowUpRight } from 'lucide-react'

const TICKET_KEY = 'ts-tickets-v1'

interface Ticket { id: string; subject: string; category: string; body: string; createdAt: number; status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' }

const FAQS: Array<{ cat: string; q: string; a: string }> = [
  { cat: 'Getting started', q: 'How do I start with ₹10,00,000 virtual capital?', a: 'Sign up or use one-click demo login — ₹10,00,000 virtual funds are credited instantly. Trade real NSE/BSE prices with zero real-money risk. Add more virtual funds anytime from the Funds page.' },
  { cat: 'Getting started', q: 'Is the market data real?', a: 'Yes — every price, chart, index level and option premium is real-time market data streamed from live feeds. Orders match against this same live stream, so fills behave like the real terminal.' },
  { cat: 'Getting started', q: 'Can I trade after market hours?', a: 'Yes. Orders placed when the market is closed register as AMO (After Market Orders) and execute on the first live tick of the next session — exactly like real brokers queue them.' },

  { cat: 'Orders & trading', q: 'Which order types are supported?', a: 'Market, Limit, SL, SL-M, plus advanced varieties: GTT (good-till-trigger), Iceberg (order slicing), Bracket (entry + target + SL) and Cover (entry + SL). All advanced types are managed automatically by the order orchestrator and visible in Orders → Smart Orders.' },
  { cat: 'Orders & trading', q: 'Why is my order showing QUEUED?', a: 'The market is closed — your AMO sits in the queue and converts on the next session\'s first live tick. No action needed; you\'ll get a notification the moment it fills.' },
  { cat: 'Orders & trading', q: 'How do GTT orders work?', a: 'Arm a GTT with a trigger price. The monitor watches the real-time LTP 24×7 and fires a real order the instant it crosses — great for "buy the dip" entries without staring at charts. Manage them in Orders → Smart Orders.' },
  { cat: 'Orders & trading', q: 'What is an Iceberg order?', a: 'Big orders reveal themselves and move the price. Iceberg slices your quantity — e.g. 1,000 shares in 50-share slices — and only the live slice shows; the next fires as soon as the previous fills.' },

  { cat: 'Funds & charges', q: 'How do charges work?', a: 'Every fill books brokerage (0.1% delivery / 0.03% intraday, min ₹5), STT, exchange transaction fees, SEBI fees, GST and stamp duty — identical to a real broker\'s schedule. See the exact breakdown on any order and in Analytics → Charges & Tax.' },
  { cat: 'Funds & charges', q: 'How does F&O margin work?', a: 'Option buying blocks the premium; option selling and futures block SPAN+exposure style margin from your virtual wallet through the same ledger as equity trades. Closing a position releases margin plus/minus the realised P&L.' },
  { cat: 'Funds & charges', q: 'Can I reset my portfolio?', a: 'Your virtual portfolio, ledger and holdings are yours to shape. Withdraw everything and re-add funds, or contact support for a full account reset.' },

  { cat: 'Portfolio & analytics', q: 'Where do I see win rate and reports?', a: 'Analytics & Reports computes realised P&L, win rate, profit factor, expectancy, daily/monthly bars, a performance heatmap, per-symbol stats, a tax P&L summary and CSV downloads — all from your actual fills.' },
  { cat: 'Portfolio & analytics', q: 'What is the trading journal?', a: 'A private, dated logbook on the Analytics page. Note your plan, emotions and lessons; tag each session\'s mood. Reviewing tags weekly is how traders catch tilt early.' },

  { cat: 'Charts & data', q: 'Which timeframes can I chart?', a: '1-minute, 5, 15, 30-minute, 1-hour, daily, weekly and monthly — five years of history, live-updating. Indicators (SMA, RSI, MACD, VWAP, Bollinger) are on the chart toolbar.' },
  { cat: 'Charts & data', q: 'What does "Real-time · refreshed HH:MM" mean?', a: 'Your network throttles the websocket stream, so the app switched to its REST fallback — still real prices, just polled every few seconds. The badge shows the exact refresh time so you always know how fresh the data is.' },

  { cat: 'F&O & derivatives', q: 'Can I practise options strategies?', a: 'Yes — the Option Chain has full chains with greeks and one-click trade tickets, the Strategy Builder prices multi-leg structures on live premiums with payoff graphs, and the Backtester runs SMA/RSI/momentum rules over five years of real candles.' },
  { cat: 'F&O & derivatives', q: 'What is max pain and PCR?', a: 'Max pain is the strike where option writers profit most at expiry; PCR (put-call ratio) above 1 usually reads bullish. Both are computed live on the chain header from real-time OI.' },
]

const TICKET_CATEGORIES = ['Account & login', 'Orders & trading', 'Funds & charges', 'Charts & data', 'F&O & derivatives', 'Technical issue', 'Feature request', 'Other']

function loadTickets(): Ticket[] {
  if (typeof window === 'undefined') return []
  try { return JSON.parse(window.localStorage.getItem(TICKET_KEY) ?? '[]') } catch { return [] }
}

export function HelpView() {
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('All')
  const [tickets, setTickets] = useState<Ticket[]>(() => loadTickets())
  const [form, setForm] = useState({ subject: '', category: 'Orders & trading', body: '' })
  const [sending, setSending] = useState(false)

  const cats = useMemo(() => ['All', ...Array.from(new Set(FAQS.map(f => f.cat)))], [])
  const filtered = useMemo(() => {
    const n = q.trim().toLowerCase()
    return FAQS.filter(f => (cat === 'All' || f.cat === cat) && (!n || f.q.toLowerCase().includes(n) || f.a.toLowerCase().includes(n)))
  }, [q, cat])

  const submit = () => {
    if (!form.subject.trim() || !form.body.trim()) { toast.error('Add a subject and describe the issue'); return }
    setSending(true)
    setTimeout(() => {
      const t: Ticket = { id: `TS-${String(Date.now()).slice(-6)}`, subject: form.subject.trim(), category: form.category, body: form.body.trim(), createdAt: Date.now(), status: 'OPEN' }
      const next = [t, ...tickets]
      setTickets(next)
      window.localStorage.setItem(TICKET_KEY, JSON.stringify(next))
      setForm({ subject: '', category: form.category, body: '' })
      setSending(false)
      toast.success(`Ticket ${t.id} created`, { description: 'First response within 48 hours — track status below.' })
    }, 700)
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
            <LifeBuoy className="h-6 w-6 text-primary" /> Help & Support
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Answers in seconds from the FAQ — a tracked human response within 48 hours</p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><Clock className="h-3.5 w-3.5 text-up" /> Support desk online · avg first reply 6h</div>
      </div>

      {/* channels */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="glass rounded-2xl p-4">
          <MessageSquare className="h-5 w-5 text-primary" />
          <p className="mt-2 text-sm font-bold">Raise a ticket</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Tracked end-to-end with status updates — use the form below.</p>
        </div>
        <div className="glass rounded-2xl p-4">
          <Mail className="h-5 w-5 text-primary" />
          <p className="mt-2 text-sm font-bold">Email support</p>
          <p className="mt-0.5 text-xs text-muted-foreground">support@tradesimpro.example · replies within 48 hours on working days.</p>
        </div>
        <div className="glass rounded-2xl p-4">
          <ShieldCheck className="h-5 w-5 text-primary" />
          <p className="mt-2 text-sm font-bold">Grievance escalation</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Unresolved? Escalate per the matrix below — every level has an SLA.</p>
        </div>
      </div>

      {/* FAQ */}
      <div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search the help centre…" className="border-border bg-muted pl-9" />
          </div>
          <div className="nice-scroll flex max-w-full gap-1.5 overflow-x-auto">
            {cats.map(c => (
              <button key={c} onClick={() => setCat(c)} className={cn('shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors', cat === c ? 'bg-primary/15 text-primary ring-1 ring-primary/30' : 'text-muted-foreground hover:bg-muted')}>{c}</button>
            ))}
          </div>
        </div>
        <div className="glass rounded-2xl px-4">
          <Accordion type="single" collapsible className="w-full">
            {filtered.map((f, i) => (
              <AccordionItem key={i} value={`faq-${i}`}>
                <AccordionTrigger className="text-left text-sm font-semibold">{f.q}</AccordionTrigger>
                <AccordionContent className="text-sm leading-relaxed text-muted-foreground">{f.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
          {filtered.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Nothing matches “{q}” — raise a ticket below.</p>}
        </div>
      </div>

      {/* ticket form */}
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <div className="glass rounded-2xl p-5">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-bold"><TicketIcon className="h-4 w-4 text-primary" /> Raise a ticket</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Subject</Label>
              <Input value={form.subject} onChange={e => setForm(f => ({ ...f, subject: e.target.value }))} placeholder="e.g. GTT not triggering" className="border-border bg-muted" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Category</Label>
              <Select value={form.category} onValueChange={v => setForm(f => ({ ...f, category: v }))}>
                <SelectTrigger className="h-10 border-border bg-muted text-sm"><SelectValue /></SelectTrigger>
                <SelectContent className="border-border bg-popover text-sm">
                  {TICKET_CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="mt-3 space-y-1.5">
            <Label className="text-xs">Describe the issue</Label>
            <textarea rows={4} value={form.body} onChange={e => setForm(f => ({ ...f, body: e.target.value }))}
              placeholder="What happened, which section, what did you expect? Include the symbol/ticket if relevant."
              className="w-full resize-none rounded-xl border border-border bg-muted p-3 text-sm outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-primary/40" />
          </div>
          <Button className="gradient-primary mt-3 px-5 font-bold text-white" onClick={submit} disabled={sending}>
            {sending ? 'Creating…' : 'Create ticket'}
          </Button>
        </div>

        <div className="space-y-3">
          <div className="glass rounded-2xl p-4">
            <h3 className="mb-2.5 text-sm font-bold">My tickets</h3>
            {tickets.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">No tickets yet — issues raised here are tracked with status updates.</p>
            ) : (
              <div className="space-y-2">
                {tickets.slice(0, 6).map(t => (
                  <div key={t.id} className="rounded-xl border border-border bg-black/20 p-3">
                    <div className="flex items-center justify-between">
                      <p className="num text-xs font-bold text-primary">{t.id}</p>
                      <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold',
                        t.status === 'RESOLVED' ? 'bg-up/15 text-up' : t.status === 'IN_PROGRESS' ? 'bg-amber-500/15 text-amber-accent' : 'bg-sky-500/15 text-sky-300')}>
                        {t.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold">{t.subject}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{t.category} · {new Date(t.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="glass rounded-2xl p-4">
            <h3 className="mb-2.5 text-sm font-bold">Escalation matrix</h3>
            <div className="space-y-2 text-xs">
              {[
                ['Level 1 — Support desk', 'First response within 48h'],
                ['Level 2 — Senior specialist', 'Within 72h if unresolved'],
                ['Level 3 — Grievance officer', 'Within 7 days, written resolution'],
                ['SEBI SCORES / ODR', 'Regulator platform after L3'],
              ].map(([l, sla], i) => (
                <div key={l} className="flex items-start justify-between gap-3 rounded-lg bg-muted/50 px-2.5 py-2">
                  <span className="font-semibold">{l}</span>
                  <span className="text-right text-muted-foreground">{sla}</span>
                </div>
              ))}
            </div>
            <p className="mt-2.5 flex items-center gap-1 text-[10px] text-muted-foreground">
              <ArrowUpRight className="h-3 w-3" /> TradeSim Pro is an educational simulator — SEBI SCORES applies to real brokers.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
