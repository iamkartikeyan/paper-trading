'use client'

/** Lightweight sections — instantly navigable, live where it matters. */
import { useQuery } from '@tanstack/react-query'
import { navigate } from '@/lib/hash-router'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { SkeletonBox } from '../atoms'
import { timeAgo, formatINR } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Construction, ArrowRight, Newspaper, Building2, Landmark, GraduationCap, LifeBuoy, Settings as SettingsIcon, Filter, CalendarDays, BarChart3, CandlestickChart, Target, Boxes } from 'lucide-react'

function Section({ icon: Icon, title, sub, children, action }: { icon: React.ElementType; title: string; sub: string; children?: React.ReactNode; action?: { label: string; to: string } }) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
            <Icon className="h-6 w-6 text-primary" /> {title}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p>
        </div>
        {action && <Button size="sm" className="gradient-primary font-bold text-white" onClick={() => navigate(action.to)}>{action.label} <ArrowRight className="ml-1 h-3.5 w-3.5" /></Button>}
      </div>
      {children ?? (
        <Card><CardContent className="flex flex-col items-center justify-center gap-3 p-14 text-center">
          <Construction className="h-10 w-10 text-primary/70" />
          <p className="font-semibold">This module is being upgraded</p>
          <p className="max-w-sm text-sm text-muted-foreground">Live markets, charts, orders and portfolio are fully operational — this section gets its full data pipeline in the next deploy.</p>
          <Button size="sm" className="gradient-primary font-bold text-white" onClick={() => navigate('/markets')}>Back to live markets</Button>
        </CardContent></Card>
      )}
    </div>
  )
}

export function BasketView() {
  return <Section icon={Boxes} title="Basket Orders" sub="Create and fire multi-stock baskets in one click" />
}

export function OptionChainView() {
  return <Section icon={CandlestickChart} title="Option Chain" sub="NIFTY, BANKNIFTY and stock F&O with live greeks" action={{ label: 'Trade NIFTY now', to: '/stock/%5ENSEI' }} />
}

export function StrategiesView() {
  return <Section icon={Target} title="F&O Strategies & Backtesting" sub="Multi-leg builders, payoff graphs and 5-year backtests" />
}

export function IpoView() {
  const { data } = useQuery({
    queryKey: ['ipo-stub'],
    queryFn: async () => (await fetch('/api/market/content?kind=ipos')).json(),
    staleTime: 120000,
  })
  const ipos = data?.ipos ?? []
  return (
    <Section icon={Building2} title="IPO Center" sub="Upcoming, open and recently listed IPOs with GMP & subscription">
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {ipos.length === 0 && Array.from({ length: 6 }).map((_, i) => <SkeletonBox key={i} className="h-40 rounded-2xl" />)}
        {ipos.map((ipo: any) => (
          <Card key={ipo.id}><CardContent className="p-5">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <span className="gradient-primary flex h-10 w-10 items-center justify-center rounded-xl text-xs font-extrabold text-white">{ipo.logoText}</span>
                <div>
                  <p className="font-bold">{ipo.name}</p>
                  <p className="text-[11px] text-muted-foreground">{ipo.type} · ₹{formatINR(ipo.issueSizeCr, { decimals: 0 })} cr</p>
                </div>
              </div>
              <span className={cn('rounded-md px-2 py-0.5 text-[10px] font-bold', ipo.status === 'OPEN' ? 'bg-up/10 text-up' : ipo.status === 'UPCOMING' ? 'bg-amber-500/10 text-amber-accent' : 'bg-muted text-muted-foreground')}>{ipo.status}</span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
              <div><p className="text-muted-foreground">Price band</p><p className="num font-semibold">₹{ipo.priceBand[0]}–{ipo.priceBand[1]}</p></div>
              <div><p className="text-muted-foreground">Subs.</p><p className="num font-semibold">{ipo.totalSubscription}×</p></div>
              <div><p className="text-muted-foreground">GMP</p><p className={cn('num font-semibold', ipo.gmp >= 0 ? 'text-up' : 'text-down')}>{ipo.gmp >= 0 ? '+' : ''}₹{ipo.gmp}</p></div>
            </div>
            <p className="mt-3 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">{ipo.about}</p>
          </CardContent></Card>
        ))}
      </div>
    </Section>
  )
}

export function MutualFundsView() {
  const { data } = useQuery({
    queryKey: ['mf-stub'],
    queryFn: async () => (await fetch('/api/market/content?kind=funds')).json(),
    staleTime: 120000,
  })
  const funds = data?.funds ?? []
  return (
    <Section icon={Landmark} title="Mutual Funds" sub="Explore top funds, NAVs, returns and SIPs">
      <div className="glass overflow-hidden rounded-2xl">
        <div className="nice-scroll max-h-[70vh] overflow-auto">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="sticky top-0 bg-card/95 backdrop-blur"><tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="py-2.5 pl-4 pr-2 font-semibold">Fund</th>
              <th className="px-2 py-2.5 text-right font-semibold">NAV</th>
              <th className="px-2 py-2.5 text-right font-semibold">1Y</th>
              <th className="px-2 py-2.5 text-right font-semibold">3Y</th>
              <th className="px-2 py-2.5 text-right font-semibold">5Y</th>
              <th className="hidden px-2 py-2.5 pr-4 text-right font-semibold sm:table-cell">AUM</th>
            </tr></thead>
            <tbody>
              {funds.map((f: any) => (
                <tr key={f.id} className="row-hover border-b border-border/60 last:border-0">
                  <td className="py-2.5 pl-4 pr-2"><p className="font-semibold">{f.name}</p><p className="text-[11px] text-muted-foreground">{f.house} · {f.subCategory}</p></td>
                  <td className="num px-2 py-2.5 text-right font-semibold">₹{Number(f.nav ?? 0).toFixed(2)}</td>
                  <td className={cn('num px-2 py-2.5 text-right font-semibold', f.returns.one >= 0 ? 'text-up' : 'text-down')}>{f.returns.one}%</td>
                  <td className={cn('num px-2 py-2.5 text-right font-semibold', f.returns.three >= 0 ? 'text-up' : 'text-down')}>{f.returns.three}%</td>
                  <td className={cn('num px-2 py-2.5 text-right font-semibold', f.returns.five >= 0 ? 'text-up' : 'text-down')}>{f.returns.five}%</td>
                  <td className="num hidden px-2 py-2.5 pr-4 text-right text-xs text-muted-foreground sm:table-cell">₹{formatINR(f.aumCr * 1e7, { decimals: 0 })}</td>
                </tr>
              ))}
              {funds.length === 0 && Array.from({ length: 8 }).map((_, i) => <tr key={i}><td colSpan={6} className="p-3"><SkeletonBox className="h-9" /></td></tr>)}
            </tbody>
          </table>
        </div>
      </div>
    </Section>
  )
}

export function NewsView() {
  const { data } = useQuery({
    queryKey: ['news-stub'],
    queryFn: async () => (await fetch('/api/market/news?limit=50')).json(),
    staleTime: 60000,
  })
  const news = data?.news ?? []
  return (
    <Section icon={Newspaper} title="News & Research" sub="Live market headlines, company actions and expert takes">
      <div className="grid gap-3 lg:grid-cols-2">
        {news.length === 0 && Array.from({ length: 8 }).map((_, i) => <SkeletonBox key={i} className="h-24 rounded-xl" />)}
        {news.map((n: any) => (
          <Card key={n.id} className="glass-hover"><CardContent className="p-4">
            <p className="text-sm font-semibold leading-snug">{n.headline}</p>
            <p className="mt-2 text-[11px] text-muted-foreground">{n.source} · {timeAgo(n.publishedAt)}</p>
          </CardContent></Card>
        ))}
      </div>
    </Section>
  )
}

export function ScreenerView() {
  return <Section icon={Filter} title="Stock Screener" sub="Filter 150+ stocks by fundamentals, technicals and sectors" action={{ label: 'Browse all stocks', to: '/markets' }} />
}

export function AnalyticsView() {
  return <Section icon={BarChart3} title="Analytics & Reports" sub="Win rate, risk-reward, P&L reports and your trading journal" action={{ label: 'View portfolio', to: '/portfolio' }} />
}

export function CalendarView() {
  return <Section icon={CalendarDays} title="Market Calendars" sub="Economic events, earnings, IPOs and market holidays" />
}

export function LearnView() {
  const courses = [
    ['Stock Market Basics', '8 lessons · 45 min', 'What is a stock exchange, indices, order types and how a trade settles.'],
    ['Technical Analysis 101', '12 lessons · 90 min', 'Candlesticks, support & resistance, moving averages and volume.'],
    ['Fundamental Analysis', '10 lessons · 80 min', 'Reading balance sheets, P&L, ratios and valuations like an analyst.'],
    ['Options Trading Guide', '14 lessons · 2 hrs', 'Calls & puts, greeks, spreads and how option sellers earn premium.'],
    ['Risk Management', '6 lessons · 35 min', 'Position sizing, stop losses and why surviving beats winning.'],
  ]
  return (
    <Section icon={GraduationCap} title="Trading Academy" sub="Structured courses from your first chart to your first F&O strategy">
      <div className="grid gap-4 md:grid-cols-2">
        {courses.map(([title, meta, body]) => (
          <Card key={title} className="glass-hover"><CardContent className="p-5">
            <p className="font-bold">{title}</p>
            <p className="mt-0.5 text-[11px] font-semibold text-primary">{meta}</p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
            <button className="mt-3 text-sm font-bold text-primary hover:underline" onClick={() => navigate('/markets')}>Start learning with live markets →</button>
          </CardContent></Card>
        ))}
      </div>
    </Section>
  )
}

export function HelpView() {
  const topics = [
    ['Getting started', 'Create an account, get ₹10L virtual capital and place your first order.'],
    ['Order types', 'Market fills instantly at LTP; LIMIT/SL sit in the engine until the live price crosses.'],
    ['Funds & ledger', 'Every fill writes brokerage, STT and charges to your double-entry ledger.'],
    ['Charts & data', '1-minute to 5-year candles with indicators, streaming 24×7.'],
    ['Technical support', 'engine@tradesimpro.example · response within 48 hours.'],
  ]
  return (
    <Section icon={LifeBuoy} title="Help & Support" sub="Answers in seconds — a human within 48 hours">
      <div className="grid gap-4 md:grid-cols-2">
        {topics.map(([t, b]) => (
          <Card key={t} className="glass-hover"><CardContent className="p-5">
            <p className="font-bold">{t}</p>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{b}</p>
          </CardContent></Card>
        ))}
      </div>
    </Section>
  )
}

export function SettingsView() {
  return <Section icon={SettingsIcon} title="Settings" sub="Theme, trading defaults and account preferences (theme toggle is in the sidebar)" />
}
