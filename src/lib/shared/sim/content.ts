/**
 * Market content — deterministic news feed, IPO pipeline, mutual funds,
 * economic/earnings calendars, FII/DII flows, bulk & block deals,
 * market holidays. Everything seeded by day so it is stable within a day
 * and refreshes naturally every morning like a real terminal.
 */
import { hashStr, mulberry32, istDateStr } from './rng'
import { NSE_COMPANIES, COMPANY_MAP, type CompanyInfo } from '../instruments-data'
import { liveQuote } from './price-model'

// ---------------------------------------------------------------------------
// News
// ---------------------------------------------------------------------------

export interface NewsItem {
  id: string
  headline: string
  summary: string
  source: string
  category: string
  symbols: string[]
  publishedAt: number
  sentiment: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL'
}

const SOURCES = ['Economic Times', 'Moneycontrol', 'Mint', 'Business Standard', 'CNBC-TV18', 'Reuters', 'NDTV Profit', 'Financial Express']
const POS = ['rises', 'gains', 'jumps', 'climbs', 'surges']
const NEG = ['falls', 'drops', 'slips', 'declines', 'loses']

function pick<T>(rand: () => number, arr: T[]): T {
  return arr[Math.floor(rand() * arr.length)]
}

export function marketNews(now = Date.now(), limit = 60): NewsItem[] {
  const dayKey = istDateStr(now)
  const seed = hashStr(`news:${dayKey}`)
  const rand = mulberry32(seed)
  const out: NewsItem[] = []
  const nifty = liveQuote('^NSEI', now)

  const macroTemplates: Array<(r: () => number) => { h: string; s: string; cat: string; sent: NewsItem['sentiment'] }> = [
    r => ({ h: `Nifty ${r() > 0.5 ? 'ends higher' : 'ends lower'} at ${Math.round(nifty.ltp).toLocaleString('en-IN')}; ${pick(r, ['banking', 'IT', 'auto', 'metal'])} stocks ${r() > 0.5 ? 'lead gains' : 'drag indices'}`, s: 'Benchmark indices closed the session with mixed cues from global peers as investors weighed quarterly earnings against macro data.', cat: 'Markets', sent: r() > 0.5 ? 'POSITIVE' : 'NEGATIVE' }),
    r => ({ h: `Sensex ${pick(r, POS)} ${Math.round(150 + r() * 500)} points; ${pick(r, ['Nifty holds key support', 'broader markets outperform', 'midcap index hits fresh high', 'volatility keeps traders cautious'])}`, s: 'The 30-share pack advanced for the second straight session amid healthy buying in heavyweights.', cat: 'Markets', sent: 'POSITIVE' }),
    r => ({ h: `FIIs ${r() > 0.5 ? 'buy' : 'sell'} ₹${(1 + r() * 6).toFixed(1)},${pick(r, ['000 cr', '500 cr'])} worth Indian equities; DIIs on the other side`, s: 'Provisional exchange data showed sustained institutional activity in cash markets.', cat: 'Institutional', sent: r() > 0.5 ? 'POSITIVE' : 'NEGATIVE' }),
    r => ({ h: `RBI ${r() > 0.4 ? 'holds' : 'cuts'} repo rate at ${(5 + r() * 0.5).toFixed(2)}%; ${pick(r, ['growth focus', 'inflation under watch', 'liquidity measures announced'])}`, s: 'The Monetary Policy Committee kept its accommodative stance while retaining the inflation forecast for the fiscal.', cat: 'Economy', sent: 'NEUTRAL' }),
    r => ({ h: `India VIX ${r() > 0.5 ? 'cools' : 'spikes'} to ${(10 + r() * 8).toFixed(2)}; options data suggests ${Math.round(nifty.ltp / 50) * 50} strike seeing heavy writing`, s: 'Derivative analysts see a trading band for the index in the near term with max pain shifting higher.', cat: 'Derivatives', sent: 'NEUTRAL' }),
    r => ({ h: `GST collections rise ${(4 + r() * 9).toFixed(1)}% to ₹${(1.5 + r() * 0.5).toFixed(2)} lakh cr in October`, s: 'Strong compliance and festival demand lifted monthly collections to a record for the month.', cat: 'Economy', sent: 'POSITIVE' }),
    r => ({ h: `Rupee ${r() > 0.5 ? 'gains' : 'slips'} ${Math.round(5 + r() * 25)} paise against dollar; ${pick(r, ['FI flows support', 'importers weigh', 'RBI seen smoothing volatility'])}`, s: 'The local unit traded in a narrow band against the greenback in a listless session.', cat: 'Currency', sent: 'NEUTRAL' }),
    r => ({ h: `Gold scales fresh high of ₹${(95 + r() * 20).toFixed(0)},000 per 10g; silver follows`, s: 'Precious metals extended their winning run on sustained festive and investment demand.', cat: 'Commodities', sent: 'POSITIVE' }),
    r => ({ h: `Crude oil ${r() > 0.5 ? 'falls below' : 'rises above'} $${(65 + r() * 15).toFixed(0)}/bbl; OPEC+ signals ${r() > 0.5 ? 'output hike' : 'extended cuts'}`, s: 'Brent futures swung as supply signals collided with demand optimism from Asia.', cat: 'Commodities', sent: 'NEUTRAL' }),
    r => ({ h: `Nifty ${r() > 0.5 ? 'bank' : 'IT'} index outshines in ${pick(r, ['a dull session', 'a buoyant session', 'volatile trade'])}; analysts see more upside`, s: 'Sector rotation continued as investors positioned for the next leg of earnings.', cat: 'Markets', sent: 'POSITIVE' }),
  ]

  for (let i = 0; i < 14; i++) {
    const t = macroTemplates[i % macroTemplates.length](rand)
    const hoursAgo = rand() * 30
    out.push({
      id: `m-${dayKey}-${i}`,
      headline: t.h.replace(/,/g, ','),
      summary: t.s,
      source: pick(rand, SOURCES),
      category: t.cat,
      symbols: [],
      publishedAt: now - hoursAgo * 3600000,
      sentiment: t.sent,
    })
  }

  // company news — 26 stories across the universe
  const shuffled = [...NSE_COMPANIES]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  const chosen = shuffled.slice(0, 26)
  chosen.forEach((c, i) => {
    const q = liveQuote(c.symbol, now)
    const up = q.changePct >= 0
    const verb = up ? pick(rand, POS) : pick(rand, NEG)
    const kind = rand()
    let h: string
    let s: string
    if (kind < 0.3) {
      const profit = Math.round((c.mcapCr / c.pe) / 4)
      const growth = (5 + rand() * 30).toFixed(1)
      h = `${c.name} Q2 results: Net profit ${rand() > 0.3 ? 'rises' : 'declines'} ${growth}% to ₹${profit.toLocaleString('en-IN')} cr`
      s = `Revenue came in ${rand() > 0.4 ? 'above' : 'below'} street estimates while margins ${rand() > 0.5 ? 'expanded' : 'contracted'} on a yearly basis.`
    } else if (kind < 0.5) {
      h = `${c.name} shares ${verb} ${Math.abs(q.changePct).toFixed(1)}% after ${pick(rand, ['brokerage upgrade', 'block deal', 'volume spike', 'new order win', 'management guidance'])}`
      s = `The stock ${up ? 'outperformed' : 'underperformed'} the sector index amid ${up ? 'strong' : 'weak'} broader market sentiment.`
    } else if (kind < 0.7) {
      h = `${pick(rand, ['Motilal Oswal', 'ICICI Securities', 'Kotak', 'Jefferies', 'CLSA'])} ${pick(rand, ['maintains BUY', 'upgrades to BUY', 'initiates with ADD', 'downgrades to HOLD'])} on ${c.name}; target ₹${Math.round(q.ltp * (1.08 + rand() * 0.2)).toLocaleString('en-IN')}`
      s = `Analysts cite ${pick(rand, ['steady order book', 'margin recovery', 'valuation comfort', 'strong balance sheet', 'sector tailwinds'])} for the revised stance.`
    } else if (kind < 0.85) {
      h = `${c.name} board approves ${pick(rand, ['capex plan', 'buyback proposal', 'fundraising of ₹' + Math.round(500 + rand() * 4000) + ' cr', 'dividend of ₹' + (c.basePrice * 0.005).toFixed(1) + '/share'])}`
      s = `The company said the move is part of its long-term growth strategy and will be funded through internal accruals.`
    } else {
      h = `FII holding in ${c.name} ${rand() > 0.5 ? 'rises' : 'falls'} to ${(c.fiiPct + (rand() - 0.5) * 2).toFixed(1)}% in September quarter`
      s = `Shareholding pattern filed with exchanges showed institutional investors ${rand() > 0.5 ? 'adding' : 'trimming'} exposure during the quarter.`
    }
    out.push({
      id: `c-${dayKey}-${i}`,
      headline: h,
      summary: s,
      source: pick(rand, SOURCES),
      category: 'Companies',
      symbols: [c.symbol],
      publishedAt: now - rand() * 44 * 3600000,
      sentiment: kind < 0.5 ? (up ? 'POSITIVE' : 'NEGATIVE') : rand() > 0.6 ? 'POSITIVE' : 'NEUTRAL',
    })
  })

  return out.sort((a, b) => b.publishedAt - a.publishedAt).slice(0, limit)
}

export function newsForSymbol(symbol: string, now = Date.now(), limit = 8): NewsItem[] {
  const c = COMPANY_MAP.get(symbol)
  const global = marketNews(now, 80).filter(n => n.symbols.includes(symbol))
  if (global.length >= limit) return global.slice(0, limit)
  // top up with deterministic per-symbol stories
  const dayKey = istDateStr(now)
  const rand = mulberry32(hashStr(`snews:${symbol}:${dayKey}`))
  const extra: NewsItem[] = []
  for (let i = global.length; i < limit; i++) {
    const q = liveQuote(symbol, now)
    const templates = [
      `${c?.name ?? symbol} trades ${q.changePct >= 0 ? 'higher' : 'lower'} by ${Math.abs(q.changePct).toFixed(2)}% at ₹${q.ltp.toFixed(2)}`,
      `Bulk deal: ${Math.round(20000 + rand() * 900000)} shares of ${c?.name ?? symbol} change hands on NSE`,
      `${c?.name ?? symbol} among top ${q.changePct >= 0 ? 'gainers' : 'losers'} in ${c?.sector ?? 'its sector'} today`,
      `${c?.name ?? symbol} ${rand() > 0.5 ? 'sees long build-up' : 'witnesses short covering'} in F&O data`,
    ]
    extra.push({
      id: `s-${symbol}-${dayKey}-${i}`,
      headline: templates[i % templates.length],
      summary: `${c?.name ?? symbol} is currently trading at ₹${q.ltp.toFixed(2)}, ${q.changePct >= 0 ? 'up' : 'down'} ${Math.abs(q.changePct).toFixed(2)}% from its previous close of ₹${q.prevClose.toFixed(2)}.`,
      source: pick(rand, SOURCES),
      category: 'Companies',
      symbols: [symbol],
      publishedAt: now - rand() * 20 * 3600000,
      sentiment: q.changePct >= 0 ? 'POSITIVE' : 'NEGATIVE',
    })
  }
  return [...global, ...extra].slice(0, limit)
}

// ---------------------------------------------------------------------------
// IPO pipeline
// ---------------------------------------------------------------------------

export interface Ipo {
  id: string
  name: string
  type: 'MAINBOARD' | 'SME'
  status: 'UPCOMING' | 'OPEN' | 'CLOSED' | 'LISTED'
  priceBand: [number, number]
  lotSize: number
  issueSizeCr: number
  openDate: string
  closeDate: string
  listingDate?: string
  listingGainPct?: number
  subscription: Record<string, number> // QIB, NII, RII, EMP
  totalSubscription: number
  gmp: number
  listingPrice?: number
  about: string
  logoText: string
}

export function ipoList(now = Date.now()): Ipo[] {
  const y = new Date(now).getUTCFullYear()
  const list: Array<Partial<Ipo> & { name: string; logoText: string; about: string }> = [
    { name: 'Tata Capital', logoText: 'TC', type: 'MAINBOARD', status: 'UPCOMING', priceBand: [410, 430], lotSize: 34, issueSizeCr: 17400, openDate: `${y}-12-04`, closeDate: `${y}-12-06`, about: 'Tata group\'s flagship NBFC offering retail loans, SME finance and wealth management.' },
    { name: 'Hero FinCorp', logoText: 'HF', type: 'MAINBOARD', status: 'UPCOMING', priceBand: [620, 652], lotSize: 22, issueSizeCr: 9000, openDate: `${y}-12-11`, closeDate: `${y}-12-13`, about: 'Hero MotoCorp-backed consumer and commercial lender with a pan-India footprint.' },
    { name: 'WeWork India', logoText: 'WW', type: 'MAINBOARD', status: 'OPEN', priceBand: [324, 340], lotSize: 44, issueSizeCr: 3200, openDate: `${y}-11-18`, closeDate: `${y}-11-20`, about: 'Premium flexible workspace operator managing 1.1 lakh desks across eight cities.' },
    { name: 'Studds Accessories', logoText: 'SA', type: 'MAINBOARD', status: 'OPEN', priceBand: [435, 458], lotSize: 30, issueSizeCr: 2100, openDate: `${y}-11-19`, closeDate: `${y}-11-21`, about: 'World\'s largest helmet manufacturer by volume, exporting to 40+ countries.' },
    { name: 'Avanse Financial', logoText: 'AF', type: 'MAINBOARD', status: 'CLOSED', priceBand: [522, 549], lotSize: 27, issueSizeCr: 4200, openDate: `${y}-11-06`, closeDate: `${y}-11-08`, about: 'Education-focussed NBFC funding students and institutions across India.' },
    { name: 'PhysicsWallah', logoText: 'PW', type: 'MAINBOARD', status: 'LISTED', priceBand: [448, 471], lotSize: 31, issueSizeCr: 4600, openDate: `${y}-10-29`, closeDate: `${y}-10-31`, listingDate: `${y}-11-04`, listingGainPct: 5.8, listingPrice: 498, about: 'Edtech platform offering affordable test-prep courses to millions of learners.' },
    { name: 'Ather Energy', logoText: 'AE', type: 'MAINBOARD', status: 'LISTED', priceBand: [304, 321], lotSize: 46, issueSizeCr: 3400, openDate: `${y}-10-14`, closeDate: `${y}-10-16`, listingDate: `${y}-10-21`, listingGainPct: -4.2, listingPrice: 307, about: 'Electric two-wheeler OEM known for the 450X scooter and its charging network.' },
    { name: 'Eternal (Zomato)', logoText: 'EZ', type: 'MAINBOARD', status: 'LISTED', priceBand: [280, 295], lotSize: 50, issueSizeCr: 8250, openDate: `${y}-09-17`, closeDate: `${y}-09-19`, listingDate: `${y}-09-24`, listingGainPct: 12.4, listingPrice: 331, about: 'Consumer internet major operating India\'s largest food delivery and quick commerce platforms.' },
    { name: 'Amanta Bio Sciences', logoText: 'AB', type: 'SME', status: 'OPEN', priceBand: [96, 101], lotSize: 1200, issueSizeCr: 62, openDate: `${y}-11-19`, closeDate: `${y}-11-21`, about: 'SME manufacturer of active pharmaceutical ingredients with EU approvals.' },
    { name: 'Kesari Logistics', logoText: 'KL', type: 'SME', status: 'UPCOMING', priceBand: [58, 61], lotSize: 2000, issueSizeCr: 24, openDate: `${y}-11-27`, closeDate: `${y}-11-29`, about: 'Regional cold-chain logistics provider serving FMCG and pharma clients.' },
    { name: 'Nova Grid Infra', logoText: 'NG', type: 'SME', status: 'CLOSED', priceBand: [142, 150], lotSize: 900, issueSizeCr: 48, openDate: `${y}-11-05`, closeDate: `${y}-11-07`, about: 'Transmission line EPC contractor with orders from state discoms.' },
    { name: 'Suraksha Diagnostic', logoText: 'SD', type: 'MAINBOARD', status: 'LISTED', priceBand: [420, 441], lotSize: 33, issueSizeCr: 1900, openDate: `${y}-10-22`, closeDate: `${y}-10-24`, listingDate: `${y}-10-30`, listingGainPct: -6.1, listingPrice: 414, about: 'Eastern India\'s largest diagnostics chain by patient volume.' },
  ]
  const rand = mulberry32(hashStr(`ipo:${y}`))
  return list.map((p, i) => {
    const qib = p.status === 'UPCOMING' ? 0 : 1 + rand() * 20
    const nii = p.status === 'UPCOMING' ? 0 : 1 + rand() * 14
    const rii = p.status === 'UPCOMING' ? 0 : 1 + rand() * 6
    const total = p.status === 'UPCOMING' ? 0 : (qib * 0.5 + nii * 0.3 + rii * 0.2)
    const gmp = p.status === 'LISTED' ? Math.round((p.listingGainPct ?? 0) * p.priceBand![1] / 100) : Math.round((rand() - 0.35) * p.priceBand![1] * 0.08)
    return {
      id: `ipo-${i}`,
      name: p.name,
      logoText: p.logoText,
      type: p.type ?? 'MAINBOARD',
      status: p.status!,
      priceBand: p.priceBand!,
      lotSize: p.lotSize!,
      issueSizeCr: p.issueSizeCr!,
      openDate: p.openDate!,
      closeDate: p.closeDate!,
      listingDate: p.listingDate,
      listingGainPct: p.listingGainPct,
      listingPrice: p.listingPrice,
      subscription: { QIB: Math.round(qib * 10) / 10, NII: Math.round(nii * 10) / 10, RII: Math.round(rii * 10) / 10, EMP: Math.round(rand() * 2 * 10) / 10 },
      totalSubscription: Math.round(total * 10) / 10,
      gmp,
      about: p.about,
    } satisfies Ipo
  })
}

// ---------------------------------------------------------------------------
// Mutual funds
// ---------------------------------------------------------------------------

export interface MutualFund {
  id: string
  name: string
  house: string
  category: string
  subCategory: string
  nav: number
  navChange: number
  aumCr: number
  expenseRatio: number
  returns: { ytd: number; one: number; three: number; five: number }
  risk: 'Low' | 'Low to Moderate' | 'Moderate' | 'Moderately High' | 'High' | 'Very High'
  rating: number
  minSip: number
  manager: string
  holdings: Array<{ symbol: string; name: string; weight: number }>
}

export function mutualFunds(now = Date.now()): MutualFund[] {
  const defs: Array<[string, string, string, string, number, number, number, number, string]> = [
    // name, house, category, sub, nav, aumCr, exp%, 5y return, manager
    ['Parag Parikh Flexi Cap Fund', 'PPFAS', 'Equity', 'Flexi Cap', 82.45, 108500, 0.63, 21.4, 'Rajeev Thakkar'],
    ['HDFC Flexi Cap Fund', 'HDFC MF', 'Equity', 'Flexi Cap', 2874.12, 69400, 0.71, 18.9, 'Rosheen Bhatt'],
    ['Quant Small Cap Fund', 'Quant MF', 'Equity', 'Small Cap', 268.9, 28300, 0.68, 26.8, 'Sandeep Tandon'],
    ['Nippon India Small Cap Fund', 'Nippon', 'Equity', 'Small Cap', 189.34, 57200, 0.57, 24.6, 'Samir Rachh'],
    ['SBI Bluechip Fund', 'SBI MF', 'Equity', 'Large Cap', 92.18, 44800, 0.62, 16.2, 'Sohini Andani'],
    ['ICICI Prudential Nifty 50 Index Fund', 'ICICI Pru', 'Index', 'Large Cap', 112.86, 68900, 0.12, 15.1, 'Nimesh Chandan'],
    ['Axis Midcap Fund', 'Axis MF', 'Equity', 'Mid Cap', 68.42, 32100, 0.53, 22.7, 'Shreyash Devalkar'],
    ['Kotak Emerging Equity Fund', 'Kotak MF', 'Equity', 'Mid Cap', 168.55, 49700, 0.47, 21.2, 'Pankaj Tibrewal'],
    ['Mirae Asset ELSS Tax Saver Fund', 'Mirae', 'Equity', 'ELSS', 54.72, 23500, 0.54, 18.4, 'Neelesh Surana'],
    ['HDFC Mid-Cap Opportunities Fund', 'HDFC MF', 'Equity', 'Mid Cap', 195.4, 68200, 0.74, 20.8, 'Chirag Setalvad'],
    ['UTI Nifty Next 50 Index Fund', 'UTI', 'Index', 'Large Cap', 27.9, 6800, 0.2, 17.6, 'Sharwan Kumar'],
    ['SBI Small Cap Fund', 'SBI MF', 'Equity', 'Small Cap', 194.26, 31500, 0.66, 23.9, 'Sohini Andani'],
    ['Tata Digital India Fund', 'Tata MF', 'Equity', 'Sectoral - Technology', 45.82, 8900, 0.79, 19.8, 'Meeta Shetty'],
    ['ICICI Prudential Value Discovery Fund', 'ICICI Pru', 'Equity', 'Value', 482.67, 47300, 0.72, 20.1, 'Sankaran Naren'],
    ['Axis Bluechip Fund', 'Axis MF', 'Equity', 'Large Cap', 62.34, 28400, 0.51, 14.6, 'Shreyash Devalkar'],
    ['Nippon India Growth Fund', 'Nippon', 'Equity', 'Mid Cap', 168.9, 34100, 0.65, 21.4, 'Dhrumil Shah'],
    ['HDFC Index Fund - Nifty 50 Plan', 'HDFC MF', 'Index', 'Large Cap', 2198.44, 45600, 0.2, 15.2, 'Arun Agarwal'],
    ['Canara Robeco Bluechip Equity Fund', 'Canara Robeco', 'Equity', 'Large Cap', 78.65, 14300, 0.39, 16.8, 'Shridatta Bhandwaldar'],
    ['Edelweiss Balanced Advantage Fund', 'Edelweiss', 'Hybrid', 'Dynamic Asset Allocation', 57.34, 9200, 0.42, 13.4, 'Bharat Lahoti'],
    ['ICICI Prudential Balanced Advantage Fund', 'ICICI Pru', 'Hybrid', 'Dynamic Asset Allocation', 76.89, 56300, 0.87, 15.9, 'Sankaran Naren'],
    ['SBI Corporate Bond Fund', 'SBI MF', 'Debt', 'Corporate Bond', 14.28, 89500, 0.25, 6.4, 'Rajeev Radhkrishnan'],
    ['HDFC Liquid Fund', 'HDFC MF', 'Debt', 'Liquid', 4218.76, 58900, 0.18, 6.2, 'Anupam Joshi'],
    ['Nippon India Gold Savings Fund', 'Nippon', 'Commodity', 'Gold FoF', 38.9, 3400, 0.14, 14.8, 'Kalpesh Ashar'],
    ['Quant ELSS Tax Saver Fund', 'Quant MF', 'Equity', 'ELSS', 428.66, 4100, 0.76, 22.4, 'Sandeep Tandon'],
    ['Motilal Oswal Nasdaq 100 FoF', 'Motilal Oswal', 'Index', 'International', 24.36, 7200, 0.22, 17.2, 'Rakesh Shetty'],
    ['Bandhan Sterling Value Fund', 'Bandhan', 'Equity', 'Value', 138.72, 3800, 0.54, 18.6, 'Manish Gunwani'],
  ]
  const rand = mulberry32(hashStr('mf'))
  const byMcap = [...NSE_COMPANIES].sort((a, b) => b.mcapCr - a.mcapCr)
  return defs.map(([name, house, category, subCategory, nav, aumCr, er, five, manager], i) => {
    const one = five * (0.5 + rand() * 0.8)
    const three = five * (0.75 + rand() * 0.4)
    const ytd = one * (0.4 + rand() * 0.5)
    const nHold = 5 + Math.floor(rand() * 4)
    const startIdx = Math.floor(rand() * 20)
    const holdings = byMcap.slice(startIdx, startIdx + nHold).map((c, j) => ({ symbol: c.symbol, name: c.name, weight: Math.round((9 - j * 1.1 - rand()) * 10) / 10 })).filter(h => h.weight > 0)
    const totalW = holdings.reduce((s, h) => s + h.weight, 0)
    return {
      id: `mf-${i}`,
      name, house, category, subCategory,
      nav: Math.round(nav * 100) / 100,
      navChange: Math.round((rand() - 0.45) * 120) / 100,
      aumCr,
      expenseRatio: er,
      returns: { ytd: r1(ytd), one: r1(one), three: r1(three), five },
      risk: category === 'Debt' ? 'Low to Moderate' : category === 'Hybrid' ? 'Moderate' : subCategory.includes('Small') ? 'Very High' : 'High',
      rating: 3 + Math.floor(rand() * 3),
      minSip: subCategory.includes('Small') ? 250 : 100,
      manager,
      holdings: holdings.map(h => ({ ...h, weight: Math.round((h.weight / totalW) * 1000) / 10 })),
    }
  })
}

// ---------------------------------------------------------------------------
// Calendars, FII/DII, deals, holidays
// ---------------------------------------------------------------------------

export function economicCalendar(now = Date.now()) {
  const day = 86400000
  const y = new Date(now).getUTCFullYear()
  return [
    { date: new Date(now + 2 * day).toISOString().slice(0, 10), time: '10:00', event: 'CPI Inflation (India)', impact: 'HIGH' as const, previous: '4.31%', forecast: '4.2%' },
    { date: new Date(now + 2 * day).toISOString().slice(0, 10), time: '17:30', event: 'IIP Growth', impact: 'MEDIUM' as const, previous: '3.5%', forecast: '3.8%' },
    { date: new Date(now + 5 * day).toISOString().slice(0, 10), time: '10:00', event: 'RBI Monetary Policy Decision', impact: 'HIGH' as const, previous: '5.25%', forecast: '5.25%' },
    { date: new Date(now + 7 * day).toISOString().slice(0, 10), time: '19:30', event: 'US Fed Rate Decision', impact: 'HIGH' as const, previous: '3.75%', forecast: '3.50%' },
    { date: new Date(now + 9 * day).toISOString().slice(0, 10), time: '11:30', event: 'GST Collections', impact: 'MEDIUM' as const, previous: '₹1.72L cr', forecast: '—' },
    { date: new Date(now + 12 * day).toISOString().slice(0, 10), time: '17:30', event: 'WPI Inflation', impact: 'MEDIUM' as const, previous: '1.88%', forecast: '2.0%' },
    { date: new Date(now + 16 * day).toISOString().slice(0, 10), time: '19:30', event: 'US Non-Farm Payrolls', impact: 'HIGH' as const, previous: '214K', forecast: '185K' },
    { date: new Date(now + 21 * day).toISOString().slice(0, 10), time: '10:00', event: 'Q2 GDP Growth (India)', impact: 'HIGH' as const, previous: '7.4%', forecast: '7.1%' },
  ]
}

export function earningsCalendar(now = Date.now()) {
  const rand = mulberry32(hashStr(`earn:${istDateStr(now)}`))
  const big = [...NSE_COMPANIES].sort((a, b) => b.mcapCr - a.mcapCr).slice(0, 40)
  const day = 86400000
  return big.slice(0, 18).map((c, i) => ({
    symbol: c.symbol,
    name: c.name,
    date: new Date(now + Math.floor(rand() * 12) * day).toISOString().slice(0, 10),
    quarter: 'Q2 FY27',
    epsEstimate: Math.round((c.basePrice / c.pe) / 4 * 100) / 100,
    prevEps: Math.round((c.basePrice / c.pe) / 4 * 0.88 * 100) / 100,
  }))
}

export function fiiDiiActivity(now = Date.now()) {
  const rand = mulberry32(hashStr(`fiidii:${istDateStr(now)}`))
  const out: Array<{ date: string; fii: number; dii: number }> = []
  for (let i = 9; i >= 0; i--) {
    const fii = Math.round((rand() - 0.48) * 6000)
    out.push({
      date: new Date(now - i * 86400000).toISOString().slice(0, 10),
      fii,
      dii: Math.round(-fii * (0.4 + rand() * 0.8) + (rand() - 0.4) * 2000),
    })
  }
  return out
}

export function bulkDeals(now = Date.now()) {
  const rand = mulberry32(hashStr(`deals:${istDateStr(now)}`))
  const pool = [...NSE_COMPANIES].sort(() => rand() - 0.5).slice(0, 10)
  const buyers = ['Goldman Sachs (Singapore)', 'Morgan Stanley Asia', 'Societe Generale', 'BofA Securities', 'LIC of India', 'SBI Mutual Fund', 'HDFC Mutual Fund', 'Copthall Mauritius', 'Government Pension Fund Global', 'Nippon India MF']
  return pool.flatMap((c, i) => {
    const q = liveQuote(c.symbol, now)
    const deals = [] as Array<Record<string, unknown>>
    const n = 1 + Math.floor(rand() * 2)
    for (let j = 0; j < n; j++) {
      deals.push({
        symbol: c.symbol,
        name: c.name,
        client: pick(rand, buyers),
        type: rand() > 0.5 ? 'Bulk' : 'Block',
        side: rand() > 0.5 ? 'BUY' : 'SELL',
        quantity: Math.round((50000 + rand() * 2000000) / 100) * 100,
        price: Math.round(q.ltp * (1 + (rand() - 0.5) * 0.01) * 100) / 100,
        valueCr: Math.round((50000 + rand() * 2000000) * q.ltp / 1e7 * 10) / 10,
      })
    }
    return deals
  }).slice(0, 14)
}

export function marketHolidays() {
  return [
    { date: '2027-01-26', day: 'Tuesday', occasion: 'Republic Day' },
    { date: '2027-02-15', day: 'Monday', occasion: 'Maha Shivratri' },
    { date: '2027-03-11', day: 'Thursday', occasion: 'Holi' },
    { date: '2027-03-22', day: 'Monday', occasion: 'Id-Ul-Fitr (Ramzan Id)' },
    { date: '2027-04-01', day: 'Thursday', occasion: 'Annual Bank Closing' },
    { date: '2027-04-14', day: 'Wednesday', occasion: 'Dr. Ambedkar Jayanti' },
    { date: '2027-04-15', day: 'Thursday', occasion: 'Good Friday' },
    { date: '2027-05-01', day: 'Saturday', occasion: 'Maharashtra Day' },
    { date: '2027-08-15', day: 'Sunday', occasion: 'Independence Day' },
    { date: '2027-08-19', day: 'Thursday', occasion: 'Parsi New Year' },
    { date: '2027-10-02', day: 'Saturday', occasion: 'Mahatma Gandhi Jayanti' },
    { date: '2027-10-15', day: 'Friday', occasion: 'Dussehra' },
    { date: '2027-11-05', day: 'Friday', occasion: 'Diwali Laxmi Pujan (Muhurat Trading)' },
    { date: '2027-11-19', day: 'Friday', occasion: 'Gurunanak Jayanti' },
    { date: '2027-12-25', day: 'Saturday', occasion: 'Christmas' },
  ]
}

function r1(x: number) { return Math.round(x * 10) / 10 }
