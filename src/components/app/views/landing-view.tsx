'use client'

/**
 * TradeSim Pro — landing page.
 * Animated hero with live market terminal, real company logo wall,
 * count-up stats, image showcase, features, steps, testimonials, pricing, CTA.
 */
import { useEffect, useRef, useState } from 'react'
import { motion, useInView } from 'framer-motion'
import { useQuery } from '@tanstack/react-query'
import { navigate } from '@/lib/hash-router'
import { runDemoLogin } from '@/lib/auto-login'
import { useLiveStore } from '@/stores/live-store'
import { IMAGES } from '@/lib/images'
import { formatINR } from '@/lib/format'
import { CompanyLogo } from '../company-logo'
import { PriceCell, ChangePill } from '../atoms'
import {
  ArrowRight, Zap, ShieldCheck, LineChart, IndianRupee, Trophy, Smartphone,
  CandlestickChart, Brain, Globe2, CheckCircle2, Star, Quote, PlayCircle, Sparkles,
  TrendingUp, BadgeCheck, Rocket,
} from 'lucide-react'

const fadeUp = {
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-60px' },
  transition: { duration: 0.55, ease: 'easeOut' as const },
}

const FEATURES = [
  { icon: Zap, title: 'Live market data, 24×7', body: 'Streaming prices for 150+ NSE & BSE stocks, indices, F&O and US markets. The feed never pauses — practise at 2pm or 2am.' },
  { icon: CandlestickChart, title: 'Professional charts', body: 'Candlestick charts with SMA overlays, volume and live LTP lines — 1-minute to 5-year timeframes.' },
  { icon: IndianRupee, title: '₹10,00,000 virtual capital', body: 'Start with ₹10 lakh demo funds. Market, Limit, SL and SL-M orders with realistic brokerage, STT & exchange charges.' },
  { icon: LineChart, title: 'Full option chain', body: 'Black-Scholes priced NIFTY & BANKNIFTY options with live greeks, OI analysis, PCR and max pain.' },
  { icon: Brain, title: 'Analytics that teach', body: 'Win rate, risk-reward, sector heatmaps and a trading journal that show exactly where you improve — and where you don\'t.' },
  { icon: Globe2, title: 'US markets included', body: 'Trade Apple, Nvidia, Tesla and 10 US mega-caps in USD — all inside the same virtual portfolio.' },
  { icon: ShieldCheck, title: 'Zero risk, by design', body: 'No real money ever changes hands. No bank details. Just you, the real market, and unlimited practice.' },
  { icon: Trophy, title: 'Compete on the leaderboard', body: 'Every trade counts. Climb the ranks against other paper traders and prove your strategy before going live.' },
]

const PLANS = [
  {
    name: 'Starter', price: '₹0', period: 'forever',
    tagline: 'Everything you need to start practising',
    features: ['₹10,00,000 virtual funds', '150+ NSE/BSE stocks + 10 US stocks', 'All order types: Market, Limit, SL, SL-M', 'Full charting suite & indicators', '5 portfolios & watchlists', 'Community leaderboard'],
    cta: 'Start free', highlight: false,
  },
  {
    name: 'Pro Trader', price: '₹299', period: '/month',
    tagline: 'For serious practice & F&O strategies',
    features: ['Everything in Starter', 'Advanced option chain & strategy builder', 'Backtesting on 5 years of data', 'Algorithmic / API trading sandbox', 'Unlimited price alerts', 'Priority data feed & support'],
    cta: 'Go Pro', highlight: true,
  },
  {
    name: 'Institutional', price: 'Custom', period: 'talk to us',
    tagline: 'For colleges, bootcamps & desks',
    features: ['Everything in Pro Trader', 'Batch onboarding & classroom mode', 'Instructor dashboard & grading', 'Custom universes & competitions', 'Dedicated account manager', 'SLA-backed support'],
    cta: 'Contact sales', highlight: false,
  },
]

const TESTIMONIALS = [
  { name: 'Aarav Mehta', role: 'Final-year student, Mumbai', text: 'I blew up two virtual portfolios before I ever touched real money. TradeSim saved me lakhs in school fees the market would have charged.', stars: 5 },
  { name: 'Priya Sharma', role: 'IT professional, Bengaluru', text: 'The option chain and greeks are exactly like my broker\'s terminal. I test every F&O strategy here first — the fill simulation is uncanny.', stars: 5 },
  { name: 'Rahul Verma', role: 'New investor, Delhi', text: 'Placed my first ever LIMIT order here instead of freezing at my broker. The 24×7 live feed means I practise after office hours.', stars: 5 },
  { name: 'Sneha Iyer', role: 'CFA Level II candidate', text: 'Fundamentals, shareholding patterns, peer comparison — it\'s a research terminal disguised as a game. My entire batch uses it.', stars: 5 },
]

/** Real companies users know — rendered as logos in a scrolling wall. */
const LOGO_WALL = [
  'AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'TSLA', 'META', 'NFLX',
  'RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'ICICIBANK', 'SBIN', 'ITC', 'BHARTIARTL',
  'LT', 'HINDUNILVR', 'MARUTI', 'TATAMOTORS', 'AXISBANK', 'KOTAKBANK', 'ASIANPAINT', 'TITAN',
  'SUNPHARMA', 'BAJFINANCE', 'WIPRO', 'ONGC', 'NTPC', 'POWERGRID', 'ADANIENT', 'DMART',
  'ZOMATO', 'NYKAA', 'PAYTM', 'HAL',
]

const STATS = [
  { value: 40000, suffix: '+', label: 'Active paper traders' },
  { value: 150, suffix: '+', label: 'NSE & BSE stocks live' },
  { value: 1200, prefix: '₹', suffix: ' Cr+', label: 'Virtual volume traded' },
  { value: 24, suffix: '×7', label: 'Live data feed' },
]

/* ------------------------------------------------------------------ */
/* Count-up number that animates when scrolled into view              */
/* ------------------------------------------------------------------ */
function CountUp({ value, prefix = '', suffix = '', duration = 1.6 }: { value: number; prefix?: string; suffix?: string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true, margin: '-40px' })
  const [display, setDisplay] = useState(0)

  useEffect(() => {
    if (!inView) return
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / (duration * 1000))
      // ease-out cubic
      const eased = 1 - Math.pow(1 - t, 3)
      setDisplay(Math.round(value * eased))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [inView, value, duration])

  return (
    <span ref={ref} className="num">
      {prefix}{display.toLocaleString('en-IN')}{suffix}
    </span>
  )
}

/* ------------------------------------------------------------------ */
/* Scrolling wall of real company logos (two rows, opposite ways)     */
/* ------------------------------------------------------------------ */
function LogoWall() {
  const half = Math.ceil(LOGO_WALL.length / 2)
  const rows = [LOGO_WALL.slice(0, half), LOGO_WALL.slice(half)]
  return (
    <div className="relative overflow-hidden py-2 [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]">
      {rows.map((row, ri) => (
        <div key={ri} className="flex overflow-hidden py-2">
          <div className={`${ri === 0 ? 'marquee-slow' : 'marquee-slow-rev'} flex shrink-0 items-center gap-3 pr-3`}>
            {[...row, ...row].map((sym, i) => (
              <div
                key={`${sym}-${i}`}
                className="glass flex h-14 w-14 shrink-0 items-center justify-center rounded-xl transition-all duration-300 hover:scale-110 hover:border-primary/50 hover:shadow-lg hover:shadow-emerald-500/10"
                title={sym}
              >
                <CompanyLogo symbol={sym} size={34} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Animated mini candlestick sparkline for the hero card              */
/* ------------------------------------------------------------------ */
function HeroSparkChart() {
  const candles = [
    { o: 34, c: 48 }, { o: 48, c: 42 }, { o: 42, c: 58 }, { o: 58, c: 52 },
    { o: 52, c: 66 }, { o: 66, c: 60 }, { o: 60, c: 76 }, { o: 76, c: 70 },
    { o: 70, c: 86 }, { o: 86, c: 80 }, { o: 80, c: 92 }, { o: 92, c: 100 },
  ]
  const W = 260, H = 120, CW = 14, GAP = 8
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-28 w-full" role="img" aria-label="Rising candlestick chart illustration">
      <defs>
        <linearGradient id="hero-spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d={`M0 ${H} ${candles.map((c, i) => `L${4 + i * (CW + GAP) + CW / 2} ${H - (c.o + c.c) / 2 * (H - 12) / 100 - 6}`).join(' ')} L${W} ${H} Z`}
        fill="url(#hero-spark-fill)"
      />
      {candles.map((c, i) => {
        const x = 4 + i * (CW + GAP)
        const up = c.c >= c.o
        const top = H - Math.max(c.o, c.c) * (H - 12) / 100 - 6
        const bot = H - Math.min(c.o, c.c) * (H - 12) / 100 - 6
        return (
          <motion.g
            key={i}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 + i * 0.09, duration: 0.4 }}
          >
            <line x1={x + CW / 2} y1={top - 5} x2={x + CW / 2} y2={bot + 5} stroke={up ? '#10b981' : '#ef4444'} strokeWidth="1.5" />
            <rect x={x} y={top} width={CW} height={Math.max(3, bot - top)} rx="2" fill={up ? '#10b981' : '#ef4444'} />
          </motion.g>
        )
      })}
    </svg>
  )
}

export function LandingView() {
  const { data: explore } = useQuery({
    queryKey: ['landing-explore'],
    queryFn: async () => {
      const res = await fetch('/api/market/explore')
      if (!res.ok) throw new Error('explore failed')
      return res.json()
    },
    staleTime: 20000,
  })
  const indices = useLiveStore(s => s.indices)
  const displayIndices = indices.length > 0
    ? indices.slice(0, 6)
    : (explore?.indices ?? []).slice(0, 6)

  const movers = explore?.gainers?.slice(0, 5) ?? []

  return (
    <div>
      {/* ================= HERO ================= */}
      <section className="relative overflow-hidden">
        <div className="grid-pattern absolute inset-0" aria-hidden />
        {/* glow blobs */}
        <div className="glow-blob absolute -top-24 right-[8%] h-64 w-64 rounded-full bg-primary/20" aria-hidden />
        <div className="glow-blob absolute bottom-0 left-[4%] h-56 w-56 rounded-full bg-amber-400/10" style={{ animationDelay: '2.5s' }} aria-hidden />

        <div className="relative mx-auto max-w-7xl px-4 pb-16 pt-14 md:px-6 md:pb-24 md:pt-20">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <div>
              <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary">
                <span className="live-dot h-1.5 w-1.5 rounded-full bg-up" />
                Markets are LIVE right now
              </motion.div>
              <motion.h1
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.08 }}
                className="mt-5 font-[family-name:var(--font-display)] text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl xl:text-6xl"
              >
                Trade real markets.
                <br />
                Lose <span className="text-gradient">nothing</span>.
              </motion.h1>
              <motion.p initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.16 }} className="mt-5 max-w-lg text-base leading-relaxed text-muted-foreground sm:text-lg">
                The most realistic paper trading platform in India. Live NSE &amp; BSE prices, professional charts,
                a real order book — and ₹10,00,000 of virtual money to learn with. Real data, virtual cash, real emotions.
              </motion.p>
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.24 }} className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  onClick={() => { void runDemoLogin() }}
                  className="gradient-primary group flex h-12 items-center gap-2 rounded-xl px-6 text-base font-bold text-white shadow-xl shadow-emerald-900/30 transition-transform hover:scale-[1.02] active:scale-[0.98]"
                >
                  Start Trading
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </button>
                <button
                  onClick={() => navigate('/features')}
                  className="flex h-12 items-center gap-2 rounded-xl border border-border bg-card px-6 text-base font-semibold transition-colors hover:border-primary/40"
                >
                  <PlayCircle className="h-4 w-4 text-primary" />
                  See how it works
                </button>
              </motion.div>
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }} className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-up" /> No credit card</span>
                <span className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-up" /> No bank details</span>
                <span className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-up" /> Setup in 30 seconds</span>
              </motion.div>
            </div>

            {/* Live terminal + hero art */}
            <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.2, duration: 0.6 }} className="relative">
              {/* AI hero art backdrop */}
              <div className="absolute -inset-6 -z-10 hidden rounded-3xl sm:block">
                <img src="/landing/hero-3d.png" alt="" aria-hidden className="h-full w-full rounded-3xl object-cover opacity-60 shadow-2xl" style={{ maskImage: 'radial-gradient(ellipse 75% 75% at 50% 50%, black 40%, transparent 100%)', WebkitMaskImage: 'radial-gradient(ellipse 75% 75% at 50% 50%, black 40%, transparent 100%)' }} />
              </div>

              <div className="glass overflow-hidden rounded-2xl shadow-2xl">
                <div className="flex items-center gap-1.5 border-b border-border px-4 py-3">
                  <span className="h-2.5 w-2.5 rounded-full bg-down/70" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" />
                  <span className="h-2.5 w-2.5 rounded-full bg-up/70" />
                  <span className="ml-2 text-[11px] font-medium text-muted-foreground">TradeSim Terminal · LIVE</span>
                  <span className="ml-auto flex items-center gap-1 text-[10px] font-bold text-up"><span className="live-dot h-1.5 w-1.5 rounded-full bg-up" /> STREAMING</span>
                </div>
                <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-3">
                  {displayIndices.map(idx => (
                    <div key={idx.symbol} className="bg-card p-3.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{idx.symbol === '^NSEI' ? 'NIFTY 50' : idx.symbol === '^BSESN' ? 'SENSEX' : idx.symbol === '^NSEBANK' ? 'BANK NIFTY' : idx.name ?? idx.symbol}</p>
                      <PriceCell value={idx.ltp} className="mt-1 text-lg font-bold" />
                      <ChangePill change={idx.change} changePct={idx.changePct} className="mt-0.5 block" />
                    </div>
                  ))}
                </div>
                <div className="border-t border-border px-4 py-3">
                  <div className="mb-1 flex items-center justify-between">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">NIFTY 50 · today</p>
                    <span className="flex items-center gap-1 text-[10px] font-bold text-up"><TrendingUp className="h-3 w-3" /> +1.24%</span>
                  </div>
                  <HeroSparkChart />
                </div>
                <div className="border-t border-border px-4 py-3">
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Top gainers · live</p>
                  <div className="space-y-1.5">
                    {movers.map(m => (
                      <div key={m.symbol} className="flex items-center justify-between text-sm">
                        <span className="flex items-center gap-2 font-semibold">
                          <CompanyLogo symbol={m.symbol} size={22} />
                          {m.symbol.replace('.NS', '')}
                        </span>
                        <span className="num text-muted-foreground">₹{formatINR(m.ltp)}</span>
                        <span className="num text-xs font-semibold text-up">+{Number(m.changePct ?? 0).toFixed(2)}%</span>
                      </div>
                    ))}
                    {movers.length === 0 && [1, 2, 3, 4].map(i => <div key={i} className="shimmer h-6 rounded" />)}
                  </div>
                </div>
              </div>
              {/* floating cards */}
              <div className="glass floaty absolute -left-6 top-1/2 hidden -translate-y-1/2 rounded-xl p-3 shadow-xl lg:block">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-up/15 text-up"><Zap className="h-4 w-4" /></span>
                  <div>
                    <p className="text-xs font-bold">Order filled in 0.2s</p>
                    <p className="num text-[10px] text-muted-foreground">BUY 10 RELIANCE @ ₹1,377</p>
                  </div>
                </div>
              </div>
              <div className="glass floaty-delay absolute -right-3 -top-5 hidden rounded-xl p-3 shadow-xl sm:block">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Portfolio</p>
                <p className="num text-base font-extrabold text-up">+₹18,420</p>
                <p className="text-[10px] text-up">+1.84% today</p>
              </div>
            </motion.div>
          </div>
        </div>

        {/* live ticker marquee */}
        <div className="relative border-y border-border bg-card/80 py-3 [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]">
          <div className="flex overflow-hidden">
            <div className="marquee-track flex shrink-0 items-center gap-8 pr-8">
              {[...(explore?.gainers ?? []), ...(explore?.losers ?? []), ...(explore?.gainers ?? [])].slice(0, 16).map((m, i) => (
                <span key={`${m.symbol}-${i}`} className="flex items-center gap-2 text-xs font-medium">
                  <CompanyLogo symbol={m.symbol} size={18} rounded="rounded-md" />
                  <span className="font-bold">{m.symbol.replace('.NS', '')}</span>
                  <span className="num text-muted-foreground">₹{formatINR(m.ltp)}</span>
                  <span className={`num ${(m.changePct ?? 0) >= 0 ? 'text-up' : 'text-down'}`}>
                    {(m.changePct ?? 0) >= 0 ? '+' : ''}{Number(m.changePct ?? 0).toFixed(2)}%
                  </span>
                </span>
              ))}
              {(explore?.gainers ?? []).length === 0 && <span className="text-xs text-muted-foreground">Loading live market data…</span>}
            </div>
          </div>
        </div>
      </section>

      {/* ================= LOGO WALL ================= */}
      <section className="py-16">
        <div className="mx-auto max-w-7xl px-4 md:px-6">
          <motion.div {...fadeUp} className="mx-auto mb-8 max-w-2xl text-center">
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight sm:text-3xl">
              Trade the companies you <span className="text-gradient">already know</span>
            </h2>
            <p className="mt-3 text-sm text-muted-foreground sm:text-base">
              Real logos, real prices, real market action — from Reliance &amp; TCS to Apple &amp; Google. Every company, one virtual portfolio.
            </p>
          </motion.div>
          <LogoWall />
        </div>
      </section>

      {/* ================= STATS (count-up) ================= */}
      <section className="border-y border-border bg-card/50 py-14">
        <div className="mx-auto max-w-7xl px-4 md:px-6">
          <motion.div {...fadeUp} className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {STATS.map(s => (
              <div key={s.label} className="glass glass-hover rounded-2xl p-6 text-center">
                <p className="font-[family-name:var(--font-display)] text-3xl font-extrabold text-primary">
                  <CountUp value={s.value} prefix={s.prefix ?? ''} suffix={s.suffix} />
                </p>
                <p className="mt-1 text-sm text-muted-foreground">{s.label}</p>
              </div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ================= SHOWCASE BENTO ================= */}
      <section className="mx-auto max-w-7xl px-4 py-20 md:px-6">
        <motion.div {...fadeUp} className="mx-auto max-w-2xl text-center">
          <h2 className="font-[family-name:var(--font-display)] text-3xl font-extrabold tracking-tight sm:text-4xl">
            A full trading terminal, <span className="text-gradient">minus the risk</span>
          </h2>
          <p className="mt-4 text-muted-foreground">
            Everything a real broker terminal has — order book, option chain, funds ledger, research — rebuilt for practice.
          </p>
        </motion.div>

        <div className="mt-12 grid gap-6 lg:grid-cols-3">
          {[
            { img: IMAGES.heroDashboard, title: 'Markets that never sleep', body: 'Track 150+ stocks with live LTP, day range, volume and 52-week stats across 11 sectors.', span: '' },
            { img: IMAGES.chartsDesk, title: 'Charts like a pro', body: 'Lightning-fast candlesticks with 8 timeframes, live LTP lines and fullscreen mode.', span: '' },
            { img: '/landing/app-phone.png', title: 'Works beautifully on mobile', body: 'A native-feel bottom navigation, fluid animations and the same live data on any screen.', span: '' },
          ].map((card, i) => (
            <motion.div key={card.title} {...fadeUp} transition={{ ...fadeUp.transition, delay: i * 0.1 }} className="glass glass-hover group overflow-hidden rounded-2xl">
              <div className="relative h-48 overflow-hidden">
                <img src={card.img} alt={card.title} className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110" loading="lazy" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent opacity-70" />
              </div>
              <div className="p-5">
                <h3 className="font-semibold">{card.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{card.body}</p>
              </div>
            </motion.div>
          ))}
        </div>
      </section>

      {/* ================= STORY SPLITS (AI images) ================= */}
      <section className="border-y border-border bg-card/50 py-20">
        <div className="mx-auto max-w-7xl px-4 md:px-6">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <motion.div {...fadeUp} className="relative">
              <img src="/landing/trader-story.png" alt="Trader practising on TradeSim Pro with live charts" className="w-full rounded-2xl border border-border object-cover shadow-2xl" loading="lazy" />
              <div className="glass floaty absolute -bottom-5 -right-3 hidden items-center gap-2.5 rounded-xl p-3 shadow-xl sm:flex">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-primary"><BadgeCheck className="h-4 w-4" /></span>
                <div>
                  <p className="text-xs font-bold">Strategy proven 3× over</p>
                  <p className="num text-[10px] text-muted-foreground">Backtested on 5y real data</p>
                </div>
              </div>
            </motion.div>
            <motion.div {...fadeUp}>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-bold text-primary"><Rocket className="h-3 w-3" /> WHY TRADESIM</span>
              <h2 className="mt-4 font-[family-name:var(--font-display)] text-3xl font-extrabold tracking-tight sm:text-4xl">
                Practise like it&apos;s real — <span className="text-primary">because it feels real</span>
              </h2>
              <p className="mt-4 text-muted-foreground">
                Realistic fills, live tick data, actual brokerage math. The only thing that isn&apos;t real is the money — which is exactly the point.
              </p>
              <div className="mt-8 grid gap-4 sm:grid-cols-2">
                {[
                  { icon: Zap, t: 'Live tick engine', b: 'Sub-second price updates from the real market feed — not delayed snapshots.' },
                  { icon: ShieldCheck, t: 'Honest slippage', b: 'Limit, SL and market orders fill the way they would at a real broker.' },
                  { icon: LineChart, t: 'Deep analytics', b: 'Win rate, drawdown, sector exposure — know your edge before you bet it.' },
                  { icon: Trophy, t: 'Prove it publicly', b: 'Climb the leaderboard. Recruiters and colleges watch the top 100.' },
                ].map(item => (
                  <div key={item.t} className="glass glass-hover rounded-xl p-4">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/12 text-primary"><item.icon className="h-4 w-4" /></span>
                    <h3 className="mt-3 text-sm font-bold">{item.t}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.b}</p>
                  </div>
                ))}
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* ================= FEATURES ================= */}
      <section className="mx-auto max-w-7xl px-4 py-20 md:px-6">
        <motion.div {...fadeUp} className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-bold text-primary"><Sparkles className="h-3 w-3" /> FEATURES</span>
          <h2 className="mt-4 font-[family-name:var(--font-display)] text-3xl font-extrabold tracking-tight sm:text-4xl">
            Built by traders, for future traders
          </h2>
        </motion.div>
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f, i) => (
            <motion.div key={f.title} {...fadeUp} transition={{ ...fadeUp.transition, delay: (i % 4) * 0.07 }} className="glass glass-hover rounded-2xl p-5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <f.icon className="h-5 w-5" />
              </span>
              <h3 className="mt-4 text-[15px] font-bold">{f.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* ================= HOW IT WORKS ================= */}
      <section className="border-y border-border bg-card/50 py-20">
        <div className="mx-auto max-w-7xl px-4 md:px-6">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <motion.div {...fadeUp} className="order-2 lg:order-1">
              <h2 className="font-[family-name:var(--font-display)] text-3xl font-extrabold tracking-tight sm:text-4xl">
                From open to first trade in <span className="text-primary">60 seconds</span>
              </h2>
              <div className="mt-8 space-y-6">
                {[
                  { n: '01', title: 'Create your free account', body: 'Email and password — that\'s it. ₹10,00,000 virtual capital is credited instantly.' },
                  { n: '02', title: 'Explore the live markets', body: 'Search 150+ stocks, open a chart, read company fundamentals and sector heatmaps.' },
                  { n: '03', title: 'Place your first order', body: 'Market, Limit, SL or SL-M — watch fills stream in real time with realistic charges.' },
                  { n: '04', title: 'Track, learn, improve', body: 'Your P&L, win rate and journal update live. Graduate to real money when you\'re ready.' },
                ].map(step => (
                  <div key={step.n} className="flex gap-4">
                    <span className="num flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-sm font-extrabold text-primary">{step.n}</span>
                    <div>
                      <h3 className="font-bold">{step.title}</h3>
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
            <motion.div {...fadeUp} className="order-1 lg:order-2">
              <img src={IMAGES.traderLaptop} alt="Trader analysing live market charts" className="w-full rounded-2xl border border-border object-cover shadow-2xl" loading="lazy" />
            </motion.div>
          </div>
        </div>
      </section>

      {/* ================= TESTIMONIALS ================= */}
      <section className="mx-auto max-w-7xl px-4 py-20 md:px-6">
        <motion.div {...fadeUp} className="mx-auto max-w-2xl text-center">
          <h2 className="font-[family-name:var(--font-display)] text-3xl font-extrabold tracking-tight sm:text-4xl">
            Loved by 40,000+ learners
          </h2>
        </motion.div>
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {TESTIMONIALS.map((t, i) => (
            <motion.figure key={t.name} {...fadeUp} transition={{ ...fadeUp.transition, delay: i * 0.08 }} className="glass glass-hover flex flex-col rounded-2xl p-5">
              <Quote className="h-5 w-5 text-primary/50" />
              <blockquote className="mt-3 flex-1 text-sm leading-relaxed text-muted-foreground">“{t.text}”</blockquote>
              <div className="mt-4 flex gap-0.5">
                {Array.from({ length: t.stars }).map((_, j) => <Star key={j} className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />)}
              </div>
              <figcaption className="mt-2">
                <p className="text-sm font-bold">{t.name}</p>
                <p className="text-xs text-muted-foreground">{t.role}</p>
              </figcaption>
            </motion.figure>
          ))}
        </div>
      </section>

      {/* ================= PRICING ================= */}
      <section className="border-y border-border bg-card/50 py-20">
        <div className="mx-auto max-w-7xl px-4 md:px-6">
          <motion.div {...fadeUp} className="mx-auto max-w-2xl text-center">
            <h2 className="font-[family-name:var(--font-display)] text-3xl font-extrabold tracking-tight sm:text-4xl">
              Simple pricing. <span className="text-gradient">Start free forever.</span>
            </h2>
            <p className="mt-3 text-muted-foreground">Paper trading should never cost real money. Upgrade only if you need the heavy artillery.</p>
          </motion.div>
          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {PLANS.map((plan, i) => (
              <motion.div
                key={plan.name}
                {...fadeUp}
                transition={{ ...fadeUp.transition, delay: i * 0.1 }}
                className={
                  plan.highlight
                    ? 'relative rounded-2xl border-2 border-primary bg-card p-6 shadow-2xl shadow-emerald-900/20'
                    : 'glass rounded-2xl p-6'
                }
              >
                {plan.highlight && (
                  <span className="gradient-primary absolute -top-3 left-1/2 -translate-x-1/2 rounded-full px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white">Most popular</span>
                )}
                <h3 className="text-lg font-bold">{plan.name}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{plan.tagline}</p>
                <p className="mt-4">
                  <span className="font-[family-name:var(--font-display)] text-4xl font-extrabold">{plan.price}</span>
                  <span className="ml-1 text-sm text-muted-foreground">{plan.period}</span>
                </p>
                <ul className="mt-6 space-y-2.5">
                  {plan.features.map(f => (
                    <li key={f} className="flex items-start gap-2 text-sm">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-up" />
                      <span className="text-muted-foreground">{f}</span>
                    </li>
                  ))}
                </ul>
                <button
                  onClick={() => { void runDemoLogin() }}
                  className={
                    plan.highlight
                      ? 'gradient-primary mt-6 h-11 w-full rounded-xl text-sm font-bold text-white transition-transform hover:scale-[1.02] active:scale-[0.98]'
                      : 'mt-6 h-11 w-full rounded-xl border border-border bg-muted/60 text-sm font-bold transition-colors hover:border-primary/40'
                  }
                >
                  {plan.cta}
                </button>
              </motion.div>
            ))}
          </div>
          <p className="mt-6 text-center text-xs text-muted-foreground">
            All plans use virtual money only. TradeSim Pro is an educational simulator — not a broker.
          </p>
        </div>
      </section>

      {/* ================= FINAL CTA (Mumbai backdrop) ================= */}
      <section className="mx-auto max-w-7xl px-4 py-20 md:px-6">
        <motion.div {...fadeUp} className="glass relative overflow-hidden rounded-3xl p-8 md:p-14">
          <img src="/landing/mumbai-market.png" alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover opacity-25" loading="lazy" />
          <div className="absolute inset-0 bg-gradient-to-r from-background via-background/85 to-background/40" aria-hidden />
          <div className="relative grid items-center gap-10 lg:grid-cols-2">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-3xl font-extrabold tracking-tight sm:text-4xl">
                Your market edge is <span className="text-gradient">one tap away</span>
              </h2>
              <p className="mt-4 max-w-md text-muted-foreground">
                Join 40,000+ Indians learning to trade the right way — on real data, with fake money, before real money is on the line.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <button onClick={() => { void runDemoLogin() }} className="gradient-primary h-12 rounded-xl px-6 text-base font-bold text-white shadow-xl shadow-emerald-900/30 transition-transform hover:scale-[1.02] active:scale-[0.98]">
                  Start trading free
                </button>
                <button onClick={() => navigate('/download')} className="flex h-12 items-center gap-2 rounded-xl border border-border bg-card px-6 text-base font-semibold transition-colors hover:border-primary/40">
                  <Smartphone className="h-4 w-4 text-primary" /> Get the app
                </button>
              </div>
            </div>
            <div className="relative hidden lg:block">
              <img src="/landing/app-phone.png" alt="TradeSim Pro mobile app" className="floaty mx-auto max-h-96 rounded-2xl border border-border object-cover shadow-2xl" loading="lazy" />
            </div>
          </div>
        </motion.div>
      </section>
    </div>
  )
}
