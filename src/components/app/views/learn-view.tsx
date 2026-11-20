'use client'

/**
 * Trading Academy — structured courses with real lesson content, progress
 * tracking, end-of-course quizzes with scoring, and a searchable glossary.
 * Progress persists on this device.
 */
import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { useLiveStore } from '@/stores/live-store'
import { EmptyState } from '../atoms'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { GraduationCap, BookOpen, CheckCircle2, ChevronRight, ChevronLeft, Trophy, Library } from 'lucide-react'
import { ConnectionBadge } from '../connection-badge'

interface Lesson { title: string; body: string }
interface Course {
  id: string
  title: string
  level: 'Beginner' | 'Intermediate' | 'Advanced'
  minutes: number
  blurb: string
  lessons: Lesson[]
  quiz: Array<{ q: string; options: string[]; answer: number }>
}

const PROGRESS_KEY = 'ts-academy-v1'
const QUIZ_KEY = 'ts-academy-quiz-v1'

const COURSES: Course[] = [
  {
    id: 'basics', title: 'Stock Market Basics', level: 'Beginner', minutes: 45,
    blurb: 'What a stock actually is, how NSE/BSE work, order types and how your trade settles.',
    lessons: [
      { title: 'What is a share?', body: 'A share is a slice of ownership in a company. When you buy one HDFC Bank share you legally own a tiny piece of the bank — its branches, loans and profits. Owners share profits through dividends and price appreciation; they also share losses. The market price is simply the last price two parties agreed on, updated every tick.' },
      { title: 'NSE, BSE and the role of SEBI', body: 'The NSE and BSE are marketplaces where buyers meet sellers; the price you see on TradeSim Pro is the real-time NSE quote. SEBI is the regulator: it licenses brokers, audits exchanges and protects investors. Companies list on exchanges through an IPO; after listing, anyone can buy or sell through a broker.' },
      { title: 'Indices: NIFTY, SENSEX and Bank Nifty', body: 'An index is a weighted basket of stocks. NIFTY 50 tracks the 50 largest NSE companies; SENSEX is BSE\'s 30-stock version. Indices let you judge "how is the market doing?" in one number — and they are also tradable through futures and options.' },
      { title: 'Order types you must know', body: 'MARKET buys instantly at the live price. LIMIT buys only at your price or better. SL (stop-loss limit) and SL-M (stop-loss market) protect positions by triggering when price crosses a level. This app also offers GTT (good-till-trigger), Iceberg, Bracket and Cover — each built on the same engine orders.' },
      { title: 'How a trade settles', body: 'Indian equity trades settle on a T+1 basis: money and shares swap hands the next working day. In this simulator fills are instant, but charges — brokerage, STT, exchange fees, GST and stamp duty — are applied exactly like a real broker would, so your P&L is honest.' },
      { title: 'Reading a quote', body: 'LTP = last traded price (real-time). Open/high/low show today\'s range; previous close anchors your day\'s change %. Volume tells you participation. Bid/ask show the best buy and sell prices right now — the spread between them is the cost of immediacy.' },
    ],
    quiz: [
      { q: 'What does LTP stand for?', options: ['Last traded price', 'Long term profit', 'Lower tax price', 'Limit trade price'], answer: 0 },
      { q: 'Which order buys instantly at the live price?', options: ['LIMIT', 'MARKET', 'SL-M', 'GTT'], answer: 1 },
      { q: 'Who regulates stock brokers in India?', options: ['RBI', 'SEBI', 'NSE', 'IRDAI'], answer: 1 },
      { q: 'Indian equity trades settle on what basis?', options: ['T+0', 'T+1', 'T+2', 'T+3'], answer: 1 },
    ],
  },
  {
    id: 'technical', title: 'Technical Analysis 101', level: 'Beginner', minutes: 90,
    blurb: 'Candles, support & resistance, moving averages, volume and the indicators on every TradeSim chart.',
    lessons: [
      { title: 'Candlesticks', body: 'Each candle shows open, high, low and close for its timeframe. A green (bullish) candle closes above its open; red closes below. Long wicks signal rejection; big bodies signal conviction. Patterns get meaning from context — trend, location and volume.' },
      { title: 'Support and resistance', body: 'Support is a price zone where buyers have repeatedly stepped in; resistance is where sellers appear. Old resistance often becomes new support after a breakout. Draw zones, not lines — markets respect areas, not decimals.' },
      { title: 'Moving averages', body: 'A 20-period SMA smooths the last 20 closes; the 50 and 200 track the medium and long trend. When the 20 crosses above the 50, momentum is improving ("golden cross"). The Stock page\'s Technicals tab shows live SMA values computed from real daily candles.' },
      { title: 'RSI — the momentum gauge', body: 'RSI(14) compares average gains to losses over 14 periods, scaled 0–100. Above 70 is overbought; below 30 oversold. Strong trends can keep RSI pinned high — treat it as context, not a blind signal.' },
      { title: 'MACD', body: 'MACD = 12-EMA minus 26-EMA, with a 9-period signal line. A MACD above its signal suggests momentum turning up. Watch the histogram: shrinking bars mean the move is losing steam even if price still rises.' },
      { title: 'Volume analysis', body: 'Volume is the fuel. Breakouts on high volume are more reliable; rallies on dying volume tend to stall. Compare today\'s volume to the 20-day average — TradeSim shows this in the Technicals tab and market depth.' },
      { title: 'Trend, trendlines and patience', body: 'An uptrend makes higher highs and higher lows. Draw trendlines along the lows; the trend stays valid while they hold. Most beginners lose money fighting trends — the simplest edge is trading with the flow, not against it.' },
    ],
    quiz: [
      { q: 'A green candle means close is…', options: ['Below open', 'Above open', 'At open', 'At day low'], answer: 1 },
      { q: 'RSI above 70 usually suggests…', options: ['Oversold', 'Overbought', 'Neutral', 'Volume spike'], answer: 1 },
      { q: 'MACD crossing above its signal line suggests…', options: ['Momentum turning up', 'Momentum turning down', 'No change', 'Market closed'], answer: 0 },
      { q: 'Breakouts are most reliable when volume is…', options: ['Zero', 'Below average', 'Above average', 'Irrelevant'], answer: 2 },
    ],
  },
  {
    id: 'fundamental', title: 'Fundamental Analysis', level: 'Intermediate', minutes: 80,
    blurb: 'Read balance sheets, P&L and cash flows like an analyst; value companies with P/E, P/B and ROE.',
    lessons: [
      { title: 'The three statements', body: 'The P&L shows revenue and profit over a period. The balance sheet snapshots assets, liabilities and equity on one day. The cash flow statement tracks real cash in and out — profits are opinions, cash is fact. All three appear on every TradeSim stock page.' },
      { title: 'P/E and earnings power', body: 'P/E = price ÷ earnings per share. It tells you how many rupees investors pay per rupee of profit. A 25 P/E means 25 years of current profits to recover the price — acceptable for growers, expensive for no-growth firms. Always compare within a sector using the Peers tab.' },
      { title: 'ROE and ROCE — quality meters', body: 'ROE measures profit generated on shareholder money; ROCE adds debt into the picture. Durable 18%+ ROE businesses tend to compound quietly. The Screener\'s "Quality compounders" preset filters exactly this for you.' },
      { title: 'Debt: the silent killer', body: 'Debt-to-equity above ~1.5 deserves scrutiny: interest eats profit precisely when business slows. Banks and NBFCs are exceptions — debt is their raw material, so compare their capital adequacy instead.' },
      { title: 'Dividends and shareholding', body: 'A dividend is cash returned to owners; yield = dividend ÷ price. Watch the shareholding trend: rising promoter stake signals confidence, rising FII flows institutional validation, heavy pledging is a red flag. All visible in the Shareholding tab.' },
      { title: 'Quarterly results discipline', body: 'Earnings seasons move prices violently. Compare revenue growth, margin direction and profit trend YoY — the Financials tab lines up five quarters so you can see acceleration or decay at a glance.' },
    ],
    quiz: [
      { q: 'P/E ratio divides price by…', options: ['Sales', 'Earnings per share', 'Book value', 'Dividend'], answer: 1 },
      { q: 'Which statement shows real cash movement?', options: ['P&L', 'Balance sheet', 'Cash flow', 'Shareholding'], answer: 2 },
      { q: 'A durable ROE above what level often signals quality?', options: ['2%', '8%', '18%', '60%'], answer: 2 },
      { q: 'High promoter pledging is generally a…', options: ['Green flag', 'Red flag', 'Neutral fact', 'Dividend'], answer: 1 },
    ],
  },
  {
    id: 'options', title: 'Options Trading Guide', level: 'Advanced', minutes: 120,
    blurb: 'Calls, puts, greeks, premium decay, spreads and how option sellers earn — with the live chain as your lab.',
    lessons: [
      { title: 'Calls and puts', body: 'A call gains when the underlying rises; a put gains when it falls. Buyers pay premium for the right (not obligation) to transact at the strike. Sellers collect premium but carry obligations — and potentially unlimited risk. The Option Chain page prices every strike in real time.' },
      { title: 'Intrinsic, extrinsic and IV', body: 'Premium = intrinsic (in-the-money value) + extrinsic (time + volatility value). High IV inflates premium; falling IV punishes buyers. The chain shows IV per strike — compare it before buying or selling.' },
      { title: 'The greeks', body: 'Delta: premium change per ₹1 move in the underlying. Theta: daily decay — the seller\'s friend, buyer\'s enemy. Gamma: how fast delta changes near strikes. Vega: sensitivity to IV. Toggle Greeks on the chain to see all four live per strike.' },
      { title: 'Spreads: defined risk', body: 'A bull call spread buys the ATM call and sells a higher call, capping both profit and loss. Spreads slash theta cost versus naked longs — the Templates tab loads straddles, strangles, condors and butterflies in one click.' },
      { title: 'Why sellers win more often', body: 'Most options expire worthless; sellers harvest theta daily while buyers need big, fast moves. The catch: one bad short can erase months of small gains — always define risk, never sell naked beyond your margin.' },
      { title: 'Reading OI and PCR', body: 'Open interest counts live contracts. Rising call OI at a strike = resistance zone; rising put OI = support. PCR above 1 signals put-heavy (bullish) positioning. Max pain marks where writers profit most — watch it on the chain header.' },
    ],
    quiz: [
      { q: 'Which gains when the underlying falls?', options: ['Call', 'Put', 'Futures long', 'None'], answer: 1 },
      { q: 'Theta measures…', options: ['IV sensitivity', 'Daily time decay', 'Rate of delta change', 'Interest'], answer: 1 },
      { q: 'PCR above 1 generally signals…', options: ['Bearish positioning', 'Bullish positioning', 'Zero volume', 'Market holiday'], answer: 1 },
      { q: 'A spread primarily limits…', options: ['Only profit', 'Both profit and loss', 'Only loss', 'Volume'], answer: 1 },
    ],
  },
  {
    id: 'risk', title: 'Risk Management', level: 'Beginner', minutes: 35,
    blurb: 'Position sizing, stop losses, drawdown maths and why surviving beats winning.',
    lessons: [
      { title: 'The 1% rule', body: 'Never risk more than 1–2% of capital on a single idea. With ₹10,00,000, that\'s a ₹10,000–20,000 max loss per trade. Position size = risk budget ÷ (entry − stop). This single rule prevents the account-killers.' },
      { title: 'Stop losses that work', body: 'A stop goes where your idea is wrong — beyond structure, not at a round % you picked from air. Place SL-M orders (Bracket and Cover orders attach one automatically after entry) so the stop exists even if your connection drops.' },
      { title: 'Drawdown maths', body: 'A 50% loss needs a 100% gain to recover. Protecting capital is asymmetric — losing less compounds harder than winning big. Track max drawdown in the Analytics tab after every session.' },
      { title: 'Correlation and baskets', body: 'Five "different" trades in five PSU banks is one big trade. The Basket Orders tool shows combined margin — treat correlated legs as a single position when sizing.' },
      { title: 'Journaling as risk control', body: 'Every revenge trade starts with an emotion. The Analytics Journal lets you tag mood per session; reviewing tags weekly catches tilt before it costs money.' },
    ],
    quiz: [
      { q: 'With ₹10L capital, the 1% rule caps risk per trade at…', options: ['₹1,000', '₹10,000', '₹1,00,000', 'No limit'], answer: 1 },
      { q: 'A 50% loss needs what gain to break even?', options: ['50%', '75%', '100%', '150%'], answer: 2 },
      { q: 'Bracket orders attach a stop…', options: ['Manually later', 'Automatically after entry', 'Never', 'Only on Fridays'], answer: 1 },
      { q: 'Five trades in five PSU banks are really…', options: ['Diversified', 'One correlated trade', 'Hedged', 'Risk-free'], answer: 1 },
    ],
  },
  {
    id: 'derivatives', title: 'Futures & Margin', level: 'Advanced', minutes: 60,
    blurb: 'Futures mechanics, cost of carry, margin, MTM and disciplined leverage.',
    lessons: [
      { title: 'What futures are', body: 'A futures contract obligates you to buy/sell the underlying at a fixed price on expiry — no premium, just margin. Price ≈ spot + cost of carry (interest minus dividend yield); the Futures tab shows the live basis per expiry.' },
      { title: 'Margin and MTM', body: 'You post ~12–14% notional as margin; profit/loss settles daily (mark-to-market). Leverage cuts both ways: a 1% index move is ~8% on margin. The F&O Positions tab marks your positions to the live chain every few seconds.' },
      { title: 'Rollover and expiry', body: 'Traders "roll" positions to the next expiry before the current one expires. Watch OI shift between expiries in the chain — heavy rollover means positions, not fresh bets.' },
      { title: 'Hedging with futures', body: 'Short futures on holdings locks in prices — a blunt but effective hedge. For cheaper, defined-risk hedges, protective puts do the same job with premium as the max cost.' },
      { title: 'Discipline with leverage', body: 'Leverage amplifies behaviour, not just returns. Cap total margin usage at 50% of capital, keep a stop on every position, and never average a losing leveraged trade.' },
    ],
    quiz: [
      { q: 'Futures price ≈ spot plus…', options: ['Dividend only', 'Cost of carry', 'Premium', 'GST'], answer: 1 },
      { q: 'Daily settlement of futures P&L is called…', options: ['Rollover', 'Mark-to-market', 'Carry', 'Basis'], answer: 1 },
      { q: 'A cheaper, defined-risk hedge than short futures is…', options: ['Naked calls', 'Protective puts', 'More futures', 'Nothing'], answer: 1 },
      { q: 'Prudent total margin usage caps at…', options: ['100%', '80%', '50%', '10%'], answer: 2 },
    ],
  },
]

const GLOSSARY: Array<{ term: string; def: string }> = [
  { term: 'AMO', def: 'After Market Order — placed after hours, queued and executed at the next session open.' },
  { term: 'ATM', def: 'At The Money — an option whose strike equals the underlying\'s current price.' },
  { term: 'Basis', def: 'Futures price minus spot price; reflects cost of carry and sentiment.' },
  { term: 'Bid / Ask', def: 'Best buy and best sell prices in the order book right now; the gap is the spread.' },
  { term: 'Bracket Order (BO)', def: 'Entry order paired automatically with a target and a stop-loss leg.' },
  { term: 'Breakout', def: 'Price closing decisively beyond a support/resistance zone, ideally on high volume.' },
  { term: 'Candlestick', def: 'Chart unit showing open, high, low and close for a timeframe.' },
  { term: 'Circuit limit', def: 'Daily ±% price band beyond which a stock cannot trade that session.' },
  { term: 'Cover Order (CO)', def: 'Market/limit entry paired with a compulsory stop-loss leg.' },
  { term: 'Delta', def: 'Change in option premium per ₹1 change in the underlying.' },
  { term: 'Drawdown', def: 'Peak-to-trough decline in account value; the risk stat that hurts most.' },
  { term: 'EPS', def: 'Earnings per share — profit ÷ number of shares.' },
  { term: 'Expiry', def: 'The date an option or futures contract stops trading and settles.' },
  { term: 'FII / DII', def: 'Foreign / Domestic Institutional Investors; their daily flows move indices.' },
  { term: 'GTT', def: 'Good Till Trigger — an armed order that fires when live price crosses your trigger.' },
  { term: 'Greeks', def: 'Delta, gamma, theta, vega — the sensitivities that describe an option\'s risk.' },
  { term: 'Iceberg order', def: 'Large order split into slices so only one slice shows in the book at a time.' },
  { term: 'ITM / OTM', def: 'In The Money / Out of The Money — whether an option has intrinsic value.' },
  { term: 'LTP', def: 'Last Traded Price — the most recent executed price, updated in real time.' },
  { term: 'Margin', def: 'Collateral blocked to hold leveraged positions like futures or short options.' },
  { term: 'Market cap', def: 'Share price × total shares; classifies stocks as large, mid or small cap.' },
  { term: 'MACD', def: 'Momentum indicator from the 12/26 EMA difference with a 9-period signal.' },
  { term: 'Max pain', def: 'Strike where option writers collectively profit most at expiry.' },
  { term: 'MTM', def: 'Mark-to-market — daily settlement of open position P&L at live prices.' },
  { term: 'OI', def: 'Open Interest — number of live derivative contracts not yet closed.' },
  { term: 'PCR', def: 'Put-Call Ratio — total put OI ÷ call OI; above 1 often reads bullish.' },
  { term: 'Premium', def: 'The price of an option; = intrinsic value + time value.' },
  { term: 'P/E', def: 'Price-to-Earnings — how much you pay per ₹1 of annual profit.' },
  { term: 'P/B', def: 'Price-to-Book — price vs accounting net worth; useful for banks.' },
  { term: 'ROE / ROCE', def: 'Return on Equity / Capital Employed — quality and efficiency meters.' },
  { term: 'RSI', def: 'Relative Strength Index (14) — momentum scaled 0-100; 70+/30- are extremes.' },
  { term: 'SL / SL-M', def: 'Stop-loss limit / stop-loss market orders that trigger at a level.' },
  { term: 'Short covering', def: 'Buying back shorts as price rises, which fuels further rallies.' },
  { term: 'SPAN', def: 'Exchange\'s portfolio-based margin system for derivatives.' },
  { term: 'STT', def: 'Securities Transaction Tax — statutory tax on exchange trades.' },
  { term: 'Theta', def: 'Option premium lost per day as expiry approaches.' },
  { term: 'VIX', def: 'India VIX — the market\'s 30-day implied volatility expectation.' },
  { term: 'Volume', def: 'Shares traded in the period; confirms the strength of price moves.' },
  { term: 'VWAP', def: 'Volume-Weighted Average Price — the day\'s institutional benchmark.' },
  { term: '52-week high / low', def: 'Highest and lowest traded prices over the past year.' },
]

export function LearnView() {
  const [tab, setTab] = useState<'courses' | 'glossary'>('courses')
  const [active, setActive] = useState<Course | null>(null)
  const [glossaryQ, setGlossaryQ] = useState('')
  const [progress, setProgress] = useState<Record<string, number[]>>(() => {
    if (typeof window === 'undefined') return {}
    try { return JSON.parse(window.localStorage.getItem(PROGRESS_KEY) ?? '{}') } catch { return {} }
  })
  const [scores, setScores] = useState<Record<string, number>>(() => {
    if (typeof window === 'undefined') return {}
    try { return JSON.parse(window.localStorage.getItem(QUIZ_KEY) ?? '{}') } catch { return {} }
  })

  const persistProgress = (p: Record<string, number[]>) => {
    setProgress(p)
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(p))
  }
  const persistScore = (s: Record<string, number>) => {
    setScores(s)
    window.localStorage.setItem(QUIZ_KEY, JSON.stringify(s))
  }

  const filteredGlossary = useMemo(() => {
    const n = glossaryQ.trim().toLowerCase()
    if (!n) return GLOSSARY
    return GLOSSARY.filter(g => g.term.toLowerCase().includes(n) || g.def.toLowerCase().includes(n))
  }, [glossaryQ])

  const live = useLiveStore(s => s.quotes['^NSEI'])

  if (active) {
    return <CoursePlayer course={active} onBack={() => setActive(null)} progress={progress} onProgress={persistProgress} score={scores[active.id]} onScore={(s) => persistScore({ ...scores, [active.id]: s })} />
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
            <GraduationCap className="h-6 w-6 text-primary" /> Trading Academy
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">From your first candle to your first iron condor — {COURSES.length} courses, {COURSES.reduce((s, c) => s + c.lessons.length, 0)} lessons, quizzes and a full glossary</p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-up/30 bg-up/10 px-3 py-1.5 text-[11px] font-semibold text-up">
          <span className="h-1.5 w-1.5 rounded-full bg-up live-dot" />
          NIFTY live ₹{(live?.ltp ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })} — practice as you learn
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button onClick={() => setTab('courses')} className={cn('rounded-lg px-3.5 py-2 text-xs font-bold transition-colors', tab === 'courses' ? 'bg-primary/15 text-primary ring-1 ring-primary/30' : 'glass text-muted-foreground')}>Courses</button>
        <button onClick={() => setTab('glossary')} className={cn('rounded-lg px-3.5 py-2 text-xs font-bold transition-colors', tab === 'glossary' ? 'bg-primary/15 text-primary ring-1 ring-primary/30' : 'glass text-muted-foreground')}>Glossary</button>
      </div>

      {tab === 'courses' && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {COURSES.map(c => {
            const done = progress[c.id]?.length ?? 0
            const pct = Math.round((done / c.lessons.length) * 100)
            const quizScore = scores[c.id]
            return (
              <motion.button key={c.id} whileHover={{ y: -3 }} onClick={() => setActive(c)} className="glass glass-hover rounded-2xl p-5 text-left">
                <div className="flex items-center justify-between">
                  <span className={cn('rounded-lg px-2 py-0.5 text-[10px] font-bold',
                    c.level === 'Beginner' ? 'bg-up/15 text-up' : c.level === 'Intermediate' ? 'bg-amber-500/15 text-amber-accent' : 'bg-down/15 text-down')}>
                    {c.level}
                  </span>
                  {quizScore != null && <span className="flex items-center gap-1 text-[10px] font-bold text-amber-accent"><Trophy className="h-3 w-3" /> {quizScore}/{c.quiz.length}</span>}
                </div>
                <p className="mt-2.5 font-bold">{c.title}</p>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{c.blurb}</p>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>{c.lessons.length} lessons · {c.minutes} min</span>
                  <span className="num font-semibold text-primary">{pct}%</span>
                </div>
              </motion.button>
            )
          })}
        </div>
      )}

      {tab === 'glossary' && (
        <div className="space-y-3">
          <Input value={glossaryQ} onChange={e => setGlossaryQ(e.target.value)} placeholder="Search 40+ terms — greeks, margin, VWAP…" className="border-border bg-muted" />
          <div className="grid gap-3 md:grid-cols-2">
            {filteredGlossary.map(g => (
              <div key={g.term} className="glass rounded-xl p-3.5">
                <p className="text-sm font-bold text-primary">{g.term}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{g.def}</p>
              </div>
            ))}
          </div>
          {filteredGlossary.length === 0 && <EmptyState icon="search" title="No terms match" body="Try a shorter search — e.g. delta, margin, VIX." />}
        </div>
      )}
    </div>
  )
}

function CoursePlayer({ course, onBack, progress, onProgress, score, onScore }: {
  course: Course
  onBack: () => void
  progress: Record<string, number[]>
  onProgress: (p: Record<string, number[]>) => void
  score?: number
  onScore: (s: number) => void
}) {
  const done = progress[course.id] ?? []
  const [idx, setIdx] = useState(Math.min(done.length, course.lessons.length - 1))
  const [showQuiz, setShowQuiz] = useState(false)
  const [answers, setAnswers] = useState<Record<number, number>>({})
  const [quizDone, setQuizDone] = useState(score != null)

  const lesson = course.lessons[idx]
  const markDone = () => {
    if (!done.includes(idx)) onProgress({ ...progress, [course.id]: [...done, idx].sort((a, b) => a - b) })
  }
  const isDone = done.includes(idx)
  const pct = Math.round((done.length / course.lessons.length) * 100)

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between">
        <Button variant="outline" className="border-border" onClick={onBack}><ChevronLeft className="mr-1 h-4 w-4" /> All courses</Button>
        <span className="text-xs text-muted-foreground"><span className="num font-bold text-primary">{pct}%</span> complete</span>
      </div>

      <div className="glass rounded-2xl p-5">
        <p className="text-[11px] font-bold uppercase tracking-wide text-primary">{course.level} · Lesson {idx + 1} of {course.lessons.length}</p>
        <h2 className="mt-1 font-[family-name:var(--font-display)] text-xl font-bold">{lesson.title}</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{lesson.body}</p>
        <div className="mt-5 flex items-center justify-between">
          <Button variant="outline" size="sm" className="border-border" disabled={idx === 0} onClick={() => setIdx(i => i - 1)}>Previous</Button>
          <button onClick={markDone} className={cn('flex items-center gap-1.5 text-xs font-bold', isDone ? 'text-up' : 'text-muted-foreground hover:text-up')}>
            <CheckCircle2 className={cn('h-4 w-4', isDone && 'fill-up/20')} /> {isDone ? 'Completed' : 'Mark complete'}
          </button>
          {idx < course.lessons.length - 1
            ? <Button size="sm" className="gradient-primary font-bold text-white" onClick={() => setIdx(i => i + 1)}>Next <ChevronRight className="ml-1 h-3.5 w-3.5" /></Button>
            : <Button size="sm" className="gradient-primary font-bold text-white" onClick={() => setShowQuiz(true)}><Trophy className="mr-1 h-3.5 w-3.5" /> Take the quiz</Button>}
        </div>
      </div>

      {/* lesson list */}
      <div className="glass rounded-2xl p-4">
        <h3 className="mb-2.5 flex items-center gap-2 text-sm font-bold"><BookOpen className="h-4 w-4 text-primary" /> {course.title} — lesson list</h3>
        <div className="space-y-1">
          {course.lessons.map((l, i) => (
            <button key={i} onClick={() => { setIdx(i); setShowQuiz(false) }} className={cn('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors', i === idx && !showQuiz ? 'bg-primary/10 text-primary font-semibold' : 'text-muted-foreground hover:bg-muted')}>
              <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold', done.includes(i) ? 'bg-up/15 text-up' : 'bg-muted')}>{done.includes(i) ? '✓' : i + 1}</span>
              {l.title}
            </button>
          ))}
        </div>
      </div>

      {/* quiz */}
      {(showQuiz || quizDone) && (
        <div className="glass rounded-2xl p-5">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-bold"><Trophy className="h-4 w-4 text-amber-accent" /> End-of-course quiz</h3>
          {!quizDone ? (
            <div className="space-y-4">
              {course.quiz.map((q, qi) => (
                <div key={qi}>
                  <p className="text-sm font-semibold">{qi + 1}. {q.q}</p>
                  <div className="mt-2 grid gap-1.5">
                    {q.options.map((o, oi) => (
                      <button key={oi} onClick={() => setAnswers(a => ({ ...a, [qi]: oi }))}
                        className={cn('rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                          answers[qi] === oi ? 'border-primary/50 bg-primary/10 font-semibold text-primary' : 'border-border hover:bg-muted')}>
                        {o}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <Button
                className="gradient-primary w-full font-bold text-white"
                disabled={Object.keys(answers).length < course.quiz.length}
                onClick={() => {
                  const s = course.quiz.reduce((acc, q, qi) => acc + (answers[qi] === q.answer ? 1 : 0), 0)
                  onScore(s)
                  setQuizDone(true)
                }}
              >
                Submit quiz
              </Button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 py-3 text-center">
              <p className="text-3xl font-extrabold text-primary">{score}/{course.quiz.length}</p>
              <p className="text-sm text-muted-foreground">{score === course.quiz.length ? 'Perfect score — market-ready material.' : score >= course.quiz.length / 2 ? 'Solid pass — revisit the misses above.' : 'Re-read the lessons and try again — the market rewards revision.'}</p>
              <Button variant="outline" size="sm" className="border-border" onClick={() => { setQuizDone(false); setAnswers({}) }}>Retake</Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
