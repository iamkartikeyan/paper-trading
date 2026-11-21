'use client'

import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { navigate } from '@/lib/hash-router'
import { runDemoLogin } from '@/lib/auto-login'
import { IMAGES } from '@/lib/images'
import { formatINR } from '@/lib/format'
import {
  Accordion, AccordionContent, AccordionItem, AccordionTrigger,
} from '@/components/ui/accordion'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import {
  ArrowRight, Calculator, ShieldCheck, Users, Rocket, Award, HeartHandshake,
  GraduationCap, FileText, Lock, Server, Eye, Smartphone, Mail, Phone, MapPin,
  BriefcaseBusiness, Building2, BadgeCheck, AlertTriangle, Scale, BookOpenCheck,
} from 'lucide-react'

const fadeUp = {
  initial: { opacity: 0, y: 20 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-40px' },
  transition: { duration: 0.5, ease: 'easeOut' as const },
}

function PageHero({ eyebrow, title, sub }: { eyebrow: string; title: React.ReactNode; sub?: string }) {
  return (
    <section className="relative overflow-hidden border-b border-border">
      <div className="grid-pattern absolute inset-0" aria-hidden />
      <div className="relative mx-auto max-w-7xl px-4 py-14 text-center md:px-6 md:py-20">
        <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-primary">
          {eyebrow}
        </motion.span>
        <motion.h1 initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.06 }} className="mx-auto mt-4 max-w-3xl font-[family-name:var(--font-display)] text-3xl font-extrabold tracking-tight sm:text-5xl">
          {title}
        </motion.h1>
        {sub && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.15 }} className="mx-auto mt-4 max-w-2xl text-muted-foreground">{sub}</motion.p>}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Brokerage calculator (Zerodha-style charges)
// ---------------------------------------------------------------------------

function BrokerageCalculator() {
  const [buy, setBuy] = useState(1000)
  const [sell, setSell] = useState(1050)
  const [qty, setQty] = useState(10)
  const [segment, setSegment] = useState<'delivery' | 'intraday' | 'fno'>('delivery')

  const result = useMemo(() => {
    const turnover = (buy + sell) * qty
    let brokerage = 0
    let stt = 0
    if (segment === 'delivery') {
      brokerage = 0
      stt = sell * qty * 0.001
    } else if (segment === 'intraday') {
      brokerage = Math.min(buy * qty * 0.0003, 20) + Math.min(sell * qty * 0.0003, 20)
      stt = sell * qty * 0.00025
    } else {
      brokerage = Math.min(buy * qty * 0.0003, 20) + Math.min(sell * qty * 0.0003, 20)
      stt = sell * qty * 0.00125
    }
    const txn = turnover * 0.0000297
    const sebi = turnover * 0.000001
    const gst = (brokerage + txn + sebi) * 0.18
    const stamp = buy * qty * (segment === 'fno' ? 0.00002 : 0.00015)
    const charges = brokerage + stt + txn + sebi + gst + stamp
    const gross = (sell - buy) * qty
    return { brokerage, stt, txn, sebi, gst, stamp, charges, gross, net: gross - charges, turnover }
  }, [buy, sell, qty, segment])

  const rows = [
    ['Brokerage', result.brokerage],
    ['STT / CTT', result.stt],
    ['Exchange txn charges', result.txn],
    ['SEBI charges', result.sebi],
    ['GST (18%)', result.gst],
    ['Stamp duty', result.stamp],
  ] as const

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Calculator className="h-4 w-4 text-primary" /> Brokerage & Charges Calculator</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Tabs value={segment} onValueChange={v => setSegment(v as never)}>
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="delivery">Delivery</TabsTrigger>
            <TabsTrigger value="intraday">Intraday</TabsTrigger>
            <TabsTrigger value="fno">F&O</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <Label htmlFor="cal-buy" className="text-xs">Buy price ₹</Label>
            <Input id="cal-buy" type="number" value={buy} onChange={e => setBuy(Number(e.target.value) || 0)} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="cal-sell" className="text-xs">Sell price ₹</Label>
            <Input id="cal-sell" type="number" value={sell} onChange={e => setSell(Number(e.target.value) || 0)} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="cal-qty" className="text-xs">Quantity</Label>
            <Input id="cal-qty" type="number" value={qty} onChange={e => setQty(Number(e.target.value) || 0)} className="mt-1" />
          </div>
        </div>
        <div className="rounded-xl border border-border">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-center justify-between border-b border-border px-4 py-2 text-sm last:border-0">
              <span className="text-muted-foreground">{label}</span>
              <span className="num font-medium">₹{value.toFixed(2)}</span>
            </div>
          ))}
          <div className="flex items-center justify-between bg-muted/60 px-4 py-2.5 text-sm font-bold">
            <span>Total charges</span>
            <span className="num">₹{result.charges.toFixed(2)}</span>
          </div>
          <div className="flex items-center justify-between px-4 py-2.5 text-sm">
            <span className="text-muted-foreground">Gross P&L</span>
            <span className={`num font-bold ${result.gross >= 0 ? 'text-up' : 'text-down'}`}>{result.gross >= 0 ? '+' : '-'}₹{Math.abs(result.gross).toFixed(2)}</span>
          </div>
          <div className="flex items-center justify-between border-t border-border bg-muted/60 px-4 py-2.5 text-sm font-bold">
            <span>Net P&L</span>
            <span className={`num ${result.net >= 0 ? 'text-up' : 'text-down'}`}>{result.net >= 0 ? '+' : '-'}₹{Math.abs(result.net).toFixed(2)}</span>
          </div>
        </div>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Charges modelled on leading discount-broker rate cards: delivery brokerage ₹0, intraday/F&O 0.03% (max ₹20 per order), STT as per exchange norms, GST 18% on brokerage + txn charges. TradeSim Pro applies the same formula to every simulated fill.
        </p>
      </CardContent>
    </Card>
  )
}

function MarginCalculator() {
  const [price, setPrice] = useState(1000)
  const [qty, setQty] = useState(50)
  const [leverage, setLeverage] = useState(5)
  const orderValue = price * qty
  const marginNeeded = orderValue / leverage
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Scale className="h-4 w-4 text-primary" /> Margin / Leverage Calculator</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="m-price" className="text-xs">Stock price ₹</Label>
            <Input id="m-price" type="number" value={price} onChange={e => setPrice(Number(e.target.value) || 0)} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="m-qty" className="text-xs">Quantity</Label>
            <Input id="m-qty" type="number" value={qty} onChange={e => setQty(Number(e.target.value) || 0)} className="mt-1" />
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between">
            <Label className="text-xs">Leverage (MIS)</Label>
            <span className="num text-sm font-bold text-primary">{leverage}×</span>
          </div>
          <Slider value={[leverage]} onValueChange={([v]) => setLeverage(v)} min={1} max={10} step={1} className="mt-2" />
          <div className="mt-1 flex justify-between text-[10px] text-muted-foreground"><span>Cash (1×)</span><span>10× intraday</span></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-muted/60 p-4">
            <p className="text-xs text-muted-foreground">Order value</p>
            <p className="num mt-1 text-xl font-extrabold">₹{formatINR(orderValue)}</p>
          </div>
          <div className="rounded-xl bg-primary/10 p-4">
            <p className="text-xs text-primary">Margin required</p>
            <p className="num mt-1 text-xl font-extrabold text-primary">₹{formatINR(marginNeeded)}</p>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">Higher leverage magnifies both gains and losses. In simulated MIS trades, a 10% adverse move at 5× leverage wipes 50% of the margin.</p>
      </CardContent>
    </Card>
  )
}

const FAQ_ITEMS = [
  { q: 'Is TradeSim Pro completely free?', a: 'Yes. The Starter plan is free forever — ₹10,00,000 virtual capital, all NSE/BSE/US stocks, every order type, full charts and the leaderboard. Paid plans add F&O strategy tools and backtesting.' },
  { q: 'Is the market data real?', a: 'Prices stream from our 24×7 market engine on 150+ NSE & BSE instruments with 5 years of historical candles, realistic volumes and company fundamentals. Optional real-data integrations (Yahoo Finance, Finnhub, Kite Connect) can be enabled with API keys.' },
  { q: 'Can I lose real money?', a: 'Never. TradeSim Pro is an educational simulator. There are no deposits, no bank links and no withdrawals — only virtual rupees.' },
  { q: 'How are fills simulated?', a: 'Market orders fill instantly at the live price with realistic slippage. Limit and SL orders sit in the matching engine and fill when the live price crosses your level — partial fills included, just like a real exchange.' },
  { q: 'What charges apply to trades?', a: 'Every simulated fill carries the same charges a discount broker would levy: brokerage, STT, exchange transaction charges, SEBI fees, GST and stamp duty. The funds ledger shows every rupee.' },
  { q: 'Can I practise options trading?', a: 'Yes — the option chain covers NIFTY, BANKNIFTY and 100+ stocks with Black-Scholes pricing, greeks, OI build-up and PCR. The strategy builder lets you construct multi-leg positions with live payoffs.' },
  { q: 'Does it work on mobile?', a: 'TradeSim Pro is fully responsive with a native-feel mobile layout, bottom navigation and touch-optimised charts. A dedicated app experience is available via the Download page.' },
  { q: 'Who is TradeSim Pro for?', a: 'Students, first-time investors, analysts preparing for live markets, colleges running trading labs, and experienced traders testing strategies — anyone who wants real-market practice with zero risk.' },
]

const CAREERS = [
  { role: 'Senior Frontend Engineer (React/Next.js)', team: 'Product Engineering', location: 'Bengaluru / Remote', type: 'Full-time' },
  { role: 'Quantitative Analyst — Market Simulation', team: 'Data & Modelling', location: 'Mumbai', type: 'Full-time' },
  { role: 'Product Designer — Trading UX', team: 'Design', location: 'Bengaluru', type: 'Full-time' },
  { role: 'Community & Education Lead', team: 'Growth', location: 'Remote (India)', type: 'Full-time' },
  { role: 'Backend Engineer — Realtime Systems (Node.js)', team: 'Product Engineering', location: 'Bengaluru / Remote', type: 'Full-time' },
  { role: 'Campus Ambassador Program', team: 'Growth', location: 'Pan-India', type: 'Internship' },
]

const LEGAL: Record<string, { title: string; updated: string; sections: Array<{ h: string; p: string }> }> = {
  'legal-terms': {
    title: 'Terms & Conditions', updated: '20 November 2026',
    sections: [
      { h: '1. Acceptance of terms', p: 'By accessing TradeSim Pro you agree to these terms. TradeSim Pro is an educational market simulation platform. It is not a stockbroker, investment adviser or portfolio manager, and is not registered with SEBI as either.' },
      { h: '2. Virtual money only', p: 'All funds, balances and securities inside TradeSim Pro are entirely virtual. No real deposits, withdrawals, pledges or settlements are possible. Virtual balances have no monetary value and cannot be transferred, sold or redeemed.' },
      { h: '3. Market data', p: 'Market data is provided by our always-on simulation engine and, where enabled, third-party providers. Data is for education only and may differ from live exchange feeds. We are not liable for trading decisions made based on simulated data.' },
      { h: '4. Acceptable use', p: 'You agree not to abuse the platform — no scraping, no attempts to manipulate the simulation engine, no sharing of accounts, and no commercial redistribution of data without written permission.' },
      { h: '5. Account termination', p: 'Accounts that violate these terms may be suspended or deleted. Since no real assets are held, account deletion carries no financial consequence.' },
      { h: '6. Changes', p: 'We may update these terms; material changes will be announced on the platform. Continued use after changes constitutes acceptance.' },
    ],
  },
  'legal-privacy': {
    title: 'Privacy Policy', updated: '20 November 2026',
    sections: [
      { h: '1. What we collect', p: 'Your name, email address, hashed password and the trades, watchlists and alerts you create. No bank details, PAN or KYC documents are ever collected — they are not needed for a virtual portfolio.' },
      { h: '2. How we use it', p: 'To operate your account, maintain your virtual portfolio and leaderboard position, and send order/alert notifications you have opted into. We do not sell personal data.' },
      { h: '3. Cookies & local storage', p: 'We use local storage for your session tokens, theme preference and onboarding progress. Analytics, if enabled, are aggregated and anonymised.' },
      { h: '4. Data retention', p: 'Account data is retained while your account is active. You may request deletion at any time from Settings — data is purged within 30 days.' },
      { h: '5. Security', p: 'Passwords are hashed with bcrypt; sessions use short-lived JWTs with refresh-token rotation. See our Security page for the full picture.' },
    ],
  },
  'legal-risk': {
    title: 'Risk Disclosure & Disclaimer', updated: '20 November 2026',
    sections: [
      { h: '1. Educational purpose', p: 'TradeSim Pro exists to teach market mechanics. Performance in a simulator — good or bad — is not indicative of results with real money.' },
      { h: '2. Real markets carry real risk', p: 'Trading and investing in securities involves substantial risk of loss. Past performance, simulated or real, does not guarantee future returns. Never invest money you cannot afford to lose.' },
      { h: '3. Real-time market data', p: 'Every price, chart, option chain and index level on TradeSim Pro is real-time market data streamed from live market feeds — not indicative or delayed numbers. Order matching runs against this same live stream with realistic charges, liquidity and slippage modelling so practice matches the real terminal experience.' },
      { h: '4. No advice', p: 'Nothing on TradeSim Pro — including news, analytics and technical indicators — constitutes investment advice. All content is for learning.' },
    ],
  },
  'legal-grievance': {
    title: 'Grievance Redressal & Escalation', updated: '20 November 2026',
    sections: [
      { h: 'Level 1 — Support desk', p: 'Raise a ticket from Help & Support. First response within 48 hours. support@tradesimpro.example' },
      { h: 'Level 2 — Grievance officer', p: 'Unresolved after 7 days? Escalate to our Grievance Officer: grievance@tradesimpro.example. Response within 15 days.' },
      { h: 'Level 3 — Escalation matrix', p: 'Principal Officer: principal@tradesimpro.example. Board-level review for matters pending beyond 30 days.' },
      { h: 'Note', p: 'As an educational platform with no securities transactions, SEBI SCORES / ODR mechanisms for investor complaints against brokers do not apply. Our internal process above covers all platform grievances.' },
    ],
  },
}

export function MarketingView({ page }: { page: string }) {
  // ---------- LEGAL ----------
  const legal = LEGAL[page]
  if (legal) {
    return (
      <div>
        <PageHero eyebrow="Legal" title={legal.title} sub={`Last updated: ${legal.updated}`} />
        <section className="mx-auto max-w-3xl px-4 py-12 md:px-6">
          <Card>
            <CardContent className="space-y-7 p-6 md:p-8">
              {legal.sections.map(s => (
                <div key={s.h}>
                  <h2 className="text-base font-bold">{s.h}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.p}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>
      </div>
    )
  }

  // ---------- ABOUT ----------
  if (page === 'about') {
    return (
      <div>
        <PageHero eyebrow="About us" title="We teach India to trade — before real money is on the line" sub="TradeSim Pro began in a Bengaluru hostel room in 2024, after our founder lost ₹40,000 in his first month of live trading. The lesson cost real money. Yours shouldn't have to." />
        <section className="mx-auto max-w-7xl px-4 py-14 md:px-6">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <motion.div {...fadeUp}>
              { }
              <img src={IMAGES.mumbaiSkyline} alt="Mumbai — India's financial capital" className="w-full rounded-2xl border border-border object-cover shadow-xl" loading="lazy" />
            </motion.div>
            <motion.div {...fadeUp} className="space-y-4 text-sm leading-relaxed text-muted-foreground">
              <h2 className="font-[family-name:var(--font-display)] text-2xl font-extrabold text-foreground">A real terminal. Fake money. Real lessons.</h2>
              <p>Most Indians meet the stock market through a demat account and ₹5,000 of hard-earned savings. There is no flight simulator for markets — beginners learn by crashing with real money.</p>
              <p>We built TradeSim Pro to be that flight simulator: an exact replica of a broker terminal — order book, option chain, funds ledger, research — running on live market data, but funded entirely with virtual rupees.</p>
              <p>Today over 40,000 learners, 120 college trading clubs and three investor-education programmes practise on TradeSim Pro every week.</p>
            </motion.div>
          </div>
          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: Users, value: '40,000+', label: 'Active learners' },
              { icon: FileText, value: '2.1 crore', label: 'Simulated orders placed' },
              { icon: GraduationCap, value: '120+', label: 'College trading clubs' },
              { icon: Award, value: '4.8 / 5', label: 'Average rating' },
            ].map((s, i) => (
              <motion.div key={s.label} {...fadeUp} transition={{ ...fadeUp.transition, delay: i * 0.07 }} className="glass glass-hover rounded-2xl p-6 text-center">
                <s.icon className="mx-auto h-6 w-6 text-primary" />
                <p className="mt-3 font-[family-name:var(--font-display)] text-2xl font-extrabold">{s.value}</p>
                <p className="mt-1 text-sm text-muted-foreground">{s.label}</p>
              </motion.div>
            ))}
          </div>
        </section>
      </div>
    )
  }

  // ---------- FEATURES ----------
  if (page === 'features') {
    const groups = [
      { title: 'Trading', items: ['Market, Limit, Stop-Loss & SL-M orders', 'Instant fills with realistic slippage', 'Partial fills & average price tracking', 'Basket orders & one-click repeat', 'AMO-style scheduled orders', 'Realistic brokerage, STT, GST & stamp duty on every fill'] },
      { title: 'Market data & research', items: ['150+ NSE & BSE stocks + 10 US mega-caps', 'Live indices: NIFTY, SENSEX, BANK NIFTY & sectoral', '5 years of historical candles, 8 timeframes', 'Company profiles, financials & shareholding patterns', 'Analyst ratings, peers & corporate actions', 'Sector heatmaps, market breadth & 52-week extremes'] },
      { title: 'F&O', items: ['NIFTY / BANKNIFTY / stock option chains', 'Black-Scholes pricing with live greeks', 'OI build-up, PCR & max-pain analysis', 'Multi-leg strategy builder with payoff graphs', 'Futures chain with cost-of-carry'] },
      { title: 'Learning & analytics', items: ['Win rate, risk-reward & streak analytics', 'Trading journal with per-trade notes', 'Tax-style P&L & charges reports', 'Screener with 15+ fundamental filters', 'Structured courses from basics to options', 'Backtesting on 5 years of data'] },
    ]
    return (
      <div>
        <PageHero eyebrow="Features" title={<>Everything a terminal has. <span className="text-gradient">Nothing a beginner fears.</span></>} sub="A complete broker-grade toolkit re-engineered for learning." />
        <section className="mx-auto max-w-7xl px-4 py-14 md:px-6">
          <div className="grid gap-6 lg:grid-cols-2">
            {groups.map((g, i) => (
              <motion.div key={g.title} {...fadeUp} transition={{ ...fadeUp.transition, delay: i * 0.06 }} className="glass rounded-2xl p-6">
                <h2 className="font-[family-name:var(--font-display)] text-lg font-extrabold">{g.title}</h2>
                <ul className="mt-4 space-y-2.5">
                  {g.items.map(item => (
                    <li key={item} className="flex items-start gap-2.5 text-sm text-muted-foreground">
                      <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> {item}
                    </li>
                  ))}
                </ul>
              </motion.div>
            ))}
          </div>
        </section>
      </div>
    )
  }

  // ---------- PRICING + CALCULATORS ----------
  if (page === 'pricing' || page === 'calculators') {
    return (
      <div>
        <PageHero eyebrow="Pricing & tools" title="Free forever. Fair when paid." sub="Paper trading should never cost real money. Upgrade only for F&O artillery and backtesting." />
        <section className="mx-auto max-w-7xl px-4 py-14 md:px-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <BrokerageCalculator />
            <MarginCalculator />
          </div>
          <div className="mt-10 rounded-2xl border border-border p-6">
            <h2 className="font-[family-name:var(--font-display)] text-lg font-extrabold">Rate card (applies to simulated fills)</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Segment</th>
                    <th className="py-2.5 pr-4 font-medium">Brokerage</th>
                    <th className="py-2.5 pr-4 font-medium">STT</th>
                    <th className="py-2.5 font-medium">Other charges</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ['Equity Delivery', '₹0 (free)', '0.1% on sell', 'Txn 0.00297% · Stamp 0.015% (buy)'],
                    ['Equity Intraday', '0.03% (max ₹20/order)', '0.025% on sell', 'Txn 0.00297% · Stamp 0.003% (buy)'],
                    ['F&O Futures', '0.03% (max ₹20/order)', '0.02% on sell', 'Txn 0.00173% · Stamp 0.002% (buy)'],
                    ['F&O Options', '₹20 per order (flat)', '0.1% on sell premium', 'Txn 0.03503% · Stamp 0.003% (buy)'],
                  ].map(row => (
                    <tr key={row[0]} className="row-hover border-b border-border last:border-0">
                      {row.map((cell, j) => <td key={j} className={j === 0 ? 'py-2.5 pr-4 font-medium' : 'num py-2.5 pr-4 text-muted-foreground'}>{cell}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    )
  }

  // ---------- CONTACT ----------
  if (page === 'contact') {
    return <ContactPage />
  }

  // ---------- CAREERS ----------
  if (page === 'careers') {
    return (
      <div>
        <PageHero eyebrow="Careers" title="Build the simulator India learns on" sub="A small, sharp team shipping a terminal used by 40,000+ traders every week." />
        <section className="mx-auto max-w-4xl px-4 py-14 md:px-6">
          <div className="space-y-4">
            {CAREERS.map(job => (
              <div key={job.role} className="glass glass-hover flex flex-col gap-3 rounded-2xl p-5 sm:flex-row sm:items-center">
                <div className="flex-1">
                  <h3 className="font-bold">{job.role}</h3>
                  <p className="mt-0.5 text-sm text-muted-foreground">{job.team} · {job.type}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-lg bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground">{job.location}</span>
                  <Button size="sm" variant="outline" className="border-primary/40 font-semibold text-primary" onClick={() => toast.success(`Application flow for "${job.role}" — send your CV to careers@tradesimpro.example`)}>
                    Apply <ArrowRight className="ml-1 h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    )
  }

  // ---------- PARTNERS / REFERRAL ----------
  if (page === 'partners' || page === 'referral') {
    const isReferral = page === 'referral'
    return (
      <div>
        <PageHero
          eyebrow={isReferral ? 'Referral program' : 'Partners & affiliates'}
          title={isReferral ? 'Invite friends. Earn Pro months.' : 'Grow with India\'s favourite trading classroom'}
          sub={isReferral ? 'Every friend who signs up and places 10 simulated trades earns you a month of Pro — free.' : 'Colleges, bootcamps, finfluencers and investor-education programmes use TradeSim Pro as their live lab.'}
        />
        <section className="mx-auto max-w-7xl px-4 py-14 md:px-6">
          <div className="grid gap-6 md:grid-cols-3">
            {[
              { icon: Building2, title: 'Campus programme', body: 'Dedicated universes, classroom leaderboards and instructor dashboards for college trading clubs — free for educational institutions.' },
              { icon: HeartHandshake, title: 'Creator partnerships', body: 'Finfluencers get co-branded leagues, revenue share on Pro upgrades and early access to new features.' },
              { icon: Rocket, title: 'Bootcamp integrations', body: 'API access to portfolios and order books lets trading courses grade students on real (simulated) performance.' },
            ].map((c, i) => (
              <motion.div key={c.title} {...fadeUp} transition={{ ...fadeUp.transition, delay: i * 0.08 }} className="glass glass-hover rounded-2xl p-6">
                <c.icon className="h-6 w-6 text-primary" />
                <h3 className="mt-4 font-bold">{c.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{c.body}</p>
                <Button variant="outline" size="sm" className="mt-4 border-primary/40 font-semibold text-primary" onClick={() => navigate('/contact')}>
                  {isReferral ? 'Learn more' : 'Become a partner'} <ArrowRight className="ml-1 h-3.5 w-3.5" />
                </Button>
              </motion.div>
            ))}
          </div>
        </section>
      </div>
    )
  }

  // ---------- SECURITY ----------
  if (page === 'security') {
    return (
      <div>
        <PageHero eyebrow="Security & trust" title="Bank-grade security. Zero money at risk." sub="Even though only virtual money is at stake, we protect your account like real money lives there." />
        <section className="mx-auto max-w-7xl px-4 py-14 md:px-6">
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: Lock, title: 'bcrypt passwords', body: 'Passwords are hashed with bcrypt (12 rounds). We never see or store your plain password.' },
              { icon: ShieldCheck, title: 'JWT + refresh rotation', body: 'Short-lived access tokens with rotating refresh tokens; every session is revocable.' },
              { icon: Server, title: 'Encrypted transport', body: 'All traffic rides TLS. Internal services talk over isolated, token-guarded channels.' },
              { icon: Eye, title: 'No financial data', body: 'We never ask for bank details, PAN or demat info — there is nothing sensitive to leak.' },
            ].map((c, i) => (
              <motion.div key={c.title} {...fadeUp} transition={{ ...fadeUp.transition, delay: i * 0.07 }} className="glass rounded-2xl p-6">
                <c.icon className="h-6 w-6 text-primary" />
                <h3 className="mt-4 font-bold">{c.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{c.body}</p>
              </motion.div>
            ))}
          </div>
        </section>
      </div>
    )
  }

  // ---------- FAQ ----------
  if (page === 'faq') {
    return (
      <div>
        <PageHero eyebrow="FAQs" title="Questions, answered" sub="Everything people ask before their first simulated trade." />
        <section className="mx-auto max-w-3xl px-4 py-14 md:px-6">
          <Accordion type="single" collapsible className="space-y-3">
            {FAQ_ITEMS.map((f, i) => (
              <AccordionItem key={f.q} value={`q-${i}`} className="glass rounded-2xl border-none px-5">
                <AccordionTrigger className="py-4 text-left text-[15px] font-semibold hover:no-underline">{f.q}</AccordionTrigger>
                <AccordionContent className="pb-4 text-sm leading-relaxed text-muted-foreground">{f.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      </div>
    )
  }

  // ---------- DOWNLOAD ----------
  if (page === 'download') {
    return (
      <div>
        <PageHero eyebrow="Download" title="TradeSim Pro, everywhere you are" sub="A native-feel experience on every device — the same live feed, the same virtual portfolio, always in sync." />
        <section className="mx-auto max-w-7xl px-4 py-14 md:px-6">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <motion.div {...fadeUp} className="space-y-4">
              { }
              <img src={IMAGES.phoneTrading} alt="TradeSim Pro mobile trading screen" className="w-full rounded-2xl border border-border object-cover shadow-2xl" loading="lazy" />
            </motion.div>
            <motion.div {...fadeUp} className="space-y-5">
              {[
                { icon: Smartphone, title: 'Mobile web app', body: 'Add to home screen for an app-like experience with offline-tolerant navigation and push-ready alerts.', action: 'Use web app', to: '/dashboard' },
                { icon: BookOpenCheck, title: 'Chrome / Edge / Safari', body: 'The full terminal — multi-pane charts, option chain, funds — runs in any modern browser.', action: 'Open terminal', to: '/dashboard' },
                { icon: Users, title: 'Campus edition', body: 'Colleges get a branded sub-domain, batch onboarding and instructor analytics.', action: 'Request access', to: '/contact' },
              ].map(c => (
                <div key={c.title} className="glass glass-hover flex items-start gap-4 rounded-2xl p-5">
                  <c.icon className="mt-0.5 h-6 w-6 shrink-0 text-primary" />
                  <div className="flex-1">
                    <h3 className="font-bold">{c.title}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{c.body}</p>
                    <button onClick={() => navigate(c.to)} className="mt-3 text-sm font-bold text-primary hover:underline">{c.action} →</button>
                  </div>
                </div>
              ))}
            </motion.div>
          </div>
        </section>
      </div>
    )
  }

  // ---------- INVESTOR AWARENESS ----------
  if (page === 'investor-awareness') {
    return (
      <div>
        <PageHero eyebrow="Investor awareness" title="Learn first. Trade small. Then scale." sub="Modeled on SEBI's investor-awareness guidance for safe participation in securities markets." />
        <section className="mx-auto max-w-4xl px-4 py-14 md:px-6">
          <div className="space-y-5">
            <Card>
              <CardContent className="p-6">
                <div className="flex items-start gap-3 rounded-xl bg-amber-500/10 p-4">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-accent" />
                  <div>
                    <p className="font-bold text-amber-accent">The golden rules of safe investing</p>
                    <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                      <li>• Invest only what you can afford to lose. Emergency funds come first.</li>
                      <li>• Never trade on tips, Telegram groups or promises of guaranteed returns.</li>
                      <li>• Check that any broker/adviser is SEBI-registered before paying fees (scores.sebi.gov.in).</li>
                      <li>• Understand the product before you buy it — leverage cuts both ways.</li>
                      <li>• Diversify; review your portfolio at fixed intervals, not after every tick.</li>
                    </ul>
                  </div>
                </div>
              </CardContent>
            </Card>
            <div className="grid gap-5 md:grid-cols-3">
              {[
                { icon: GraduationCap, title: 'Free courses', body: 'Basics of markets, technical & fundamental analysis, options — inside the Learn section.' },
                { icon: Calculator, title: 'Practice tools', body: 'Brokerage and margin calculators so charges never surprise you.' },
                { icon: Scale, title: 'Simulator-first', body: 'Test every strategy on TradeSim Pro before deploying real capital.' },
              ].map(c => (
                <div key={c.title} className="glass rounded-2xl p-5">
                  <c.icon className="h-5 w-5 text-primary" />
                  <h3 className="mt-3 font-bold">{c.title}</h3>
                  <p className="mt-1.5 text-sm text-muted-foreground">{c.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    )
  }

  // ---------- fallback ----------
  return (
    <div>
      <PageHero eyebrow="TradeSim Pro" title="Page coming soon" sub="This section is being polished. Meanwhile, the trading terminal is fully live." />
      <section className="mx-auto max-w-4xl px-4 py-16 text-center md:px-6">
        <Button className="gradient-primary font-bold text-white" onClick={() => { void runDemoLogin() }}>Start trading free <ArrowRight className="ml-1 h-4 w-4" /></Button>
      </section>
    </div>
  )
}

/** Contact page — own component so its hooks never sit behind a conditional return. */
function ContactPage() {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  return (
    <div>
      <PageHero eyebrow="Contact us" title="Talk to a human" sub="Questions about the platform, partnerships or campus programmes — we reply within 48 hours." />
      <section className="mx-auto max-w-4xl px-4 py-14 md:px-6">
        <div className="grid gap-6 md:grid-cols-3">
          {[
            { icon: Mail, label: 'Email', value: 'hello@tradesimpro.example' },
            { icon: Phone, label: 'Phone', value: '+91 80-4000-1234 (Mon–Fri, 9am–6pm IST)' },
            { icon: MapPin, label: 'Office', value: '4th Floor, Prestige Tech Park, Kadubeesanahalli, Bengaluru 560103' },
          ].map(c => (
            <div key={c.label} className="glass rounded-2xl p-5">
              <c.icon className="h-5 w-5 text-primary" />
              <p className="mt-3 text-sm font-bold">{c.label}</p>
              <p className="mt-1 text-sm text-muted-foreground">{c.value}</p>
            </div>
          ))}
        </div>
        <Card className="mt-8">
          <CardContent className="space-y-4 p-6">
            <div>
              <Label htmlFor="c-email">Your email</Label>
              <Input id="c-email" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" className="mt-1.5" />
            </div>
            <div>
              <Label htmlFor="c-msg">Message</Label>
              <textarea
                id="c-msg"
                value={message}
                onChange={e => setMessage(e.target.value)}
                rows={5}
                placeholder="How can we help?"
                className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
              />
            </div>
            <Button className="gradient-primary w-full font-bold text-white sm:w-auto" onClick={() => { toast.success('Message sent — we will get back within 48 hours'); setEmail(''); setMessage('') }}>
              Send message
            </Button>
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
