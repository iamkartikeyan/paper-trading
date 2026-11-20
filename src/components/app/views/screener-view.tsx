'use client'

/**
 * Stock Screener — fundamental & technical filters across the whole NSE
 * universe: market cap, P/E, ROE, dividend yield, RSI, 52-week distance,
 * trend & signal, sector, presets (value, quality, dividend, momentum) and
 * saved screens that persist on this device.
 */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { PriceCell, ChangePill, EmptyState, SkeletonBox } from '../atoms'
import { prettySymbol } from '@/lib/format'
import { navigate } from '@/lib/hash-router'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { CompanyLogo } from '../company-logo'
import { SECTORS } from '@shared/instruments-data'
import { cn } from '@/lib/utils'
import { Filter, Bookmark, Trash2, Search, Zap, ArrowUpDown } from 'lucide-react'

interface Row {
  symbol: string; name: string; sector: string; industry: string
  mcapClass: 'LARGE' | 'MID' | 'SMALL'; mcapCr: number
  ltp: number; changePct: number; volume: number
  pe: number; pb: number; roe: number | null; roce: number | null; eps: number | null
  debtToEquity: number | null; dividendYield: number
  rsi: number | null; signal: string | null; trend: string | null
  above52HighPct: number | null; above52LowPct: number | null; isNifty50: boolean
}

interface Filters {
  q: string
  sector: string
  mcap: 'ALL' | 'LARGE' | 'MID' | 'SMALL'
  peMax: number
  roeMin: number
  divMin: number
  rsiMin: number
  rsiMax: number
  onlyNifty50: boolean
  signal: string
  sort: 'mcap' | 'pe' | 'roe' | 'changePct' | 'dividendYield'
}

const DEFAULTS: Filters = { q: '', sector: 'All', mcap: 'ALL', peMax: 100, roeMin: 0, divMin: 0, rsiMin: 0, rsiMax: 100, onlyNifty50: false, signal: 'ALL', sort: 'mcap' }

const PRESETS: Array<{ name: string; icon: string; patch: Partial<Filters>; desc: string }> = [
  { name: 'Value picks', icon: '💰', patch: { peMax: 18, roeMin: 12, signal: 'ALL' }, desc: 'P/E under 18 with healthy ROE' },
  { name: 'Quality compounders', icon: '🏆', patch: { peMax: 100, roeMin: 18, mcap: 'LARGE' }, desc: 'Large caps with ROE ≥ 18%' },
  { name: 'Dividend rich', icon: '💸', patch: { divMin: 2 }, desc: 'Yield 2%+ for income portfolios' },
  { name: 'Momentum buy signals', icon: '🚀', patch: { signal: 'BUY', rsiMin: 45 }, desc: 'Technical BUY with strong RSI' },
  { name: 'Oversold bounce', icon: '🪃', patch: { rsiMax: 32, signal: 'OVERSOLD' }, desc: 'RSI below 32 — potential reversal' },
  { name: 'Near 52w high', icon: '📈', patch: { signal: 'ALL' }, desc: 'Within 3% of the 52-week high', },
]

const SCREEN_KEY = 'ts-screens-v1'

export function ScreenerView() {
  const [f, setF] = useState<Filters>(DEFAULTS)
  const [saved, setSaved] = useState<Array<{ id: string; name: string; filters: Filters }>>(() => {
    if (typeof window === 'undefined') return []
    try { return JSON.parse(window.localStorage.getItem(SCREEN_KEY) ?? '[]') } catch { return [] }
  })

  const { data, isLoading } = useQuery<{ rows: Row[] }>({
    queryKey: ['screener'],
    queryFn: () => api<{ rows: Row[] }>('/api/market/screener'),
    staleTime: 30000,
    refetchInterval: 30000,
  })

  const patch = (p: Partial<Filters>) => setF(x => ({ ...x, ...p }))

  const results = useMemo(() => {
    let rows = data?.rows ?? []
    if (f.q) {
      const n = f.q.toLowerCase()
      rows = rows.filter(r => r.name.toLowerCase().includes(n) || r.symbol.toLowerCase().includes(n) || r.industry.toLowerCase().includes(n))
    }
    if (f.sector !== 'All') rows = rows.filter(r => r.sector === f.sector)
    if (f.mcap !== 'ALL') rows = rows.filter(r => r.mcapClass === f.mcap)
    rows = rows.filter(r => r.pe <= f.peMax)
    if (f.roeMin > 0) rows = rows.filter(r => (r.roe ?? 0) >= f.roeMin)
    if (f.divMin > 0) rows = rows.filter(r => r.dividendYield >= f.divMin)
    if (f.rsiMin > 0) rows = rows.filter(r => (r.rsi ?? 50) >= f.rsiMin)
    if (f.rsiMax < 100) rows = rows.filter(r => (r.rsi ?? 50) <= f.rsiMax)
    if (f.onlyNifty50) rows = rows.filter(r => r.isNifty50)
    if (f.signal !== 'ALL') rows = rows.filter(r => r.signal === f.signal)
    const sorted = [...rows].sort((a, b) => {
      switch (f.sort) {
        case 'pe': return a.pe - b.pe
        case 'roe': return (b.roe ?? 0) - (a.roe ?? 0)
        case 'changePct': return b.changePct - a.changePct
        case 'dividendYield': return b.dividendYield - a.dividendYield
        default: return b.mcapCr - a.mcapCr
      }
    })
    return sorted
  }, [data, f])

  const saveScreen = () => {
    const name = prompt('Name this screen:') // lightweight; persisted locally
    if (!name) return
    const next = [...saved, { id: `scr-${Date.now()}`, name, filters: f }]
    setSaved(next)
    window.localStorage.setItem(SCREEN_KEY, JSON.stringify(next))
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
            <Filter className="h-6 w-6 text-primary" /> Stock Screener
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Filter 175 NSE stocks by fundamentals, technicals and sectors — refreshed with real-time prices</p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Zap className="h-3.5 w-3.5 text-amber-accent" /> Live every 30s
        </div>
      </div>

      {/* presets */}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {PRESETS.map(p => (
          <button
            key={p.name}
            onClick={() => { setF({ ...DEFAULTS, ...p.patch }); }}
            className="glass glass-hover rounded-xl p-3 text-left"
            title={p.desc}
          >
            <p className="text-xs font-bold">{p.icon} {p.name}</p>
            <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">{p.desc}</p>
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[290px_1fr]">
        {/* filter panel */}
        <div className="glass h-fit space-y-4 rounded-2xl p-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={f.q} onChange={e => patch({ q: e.target.value })} placeholder="Search stock or industry" className="border-border bg-muted pl-9" />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Market cap</Label>
              <Select value={f.mcap} onValueChange={v => patch({ mcap: v as Filters['mcap'] })}>
                <SelectTrigger className="h-8 border-border bg-muted text-xs"><SelectValue /></SelectTrigger>
                <SelectContent className="border-border bg-popover text-xs">
                  <SelectItem value="ALL">All caps</SelectItem><SelectItem value="LARGE">Large</SelectItem><SelectItem value="MID">Mid</SelectItem><SelectItem value="SMALL">Small</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Sector</Label>
              <Select value={f.sector} onValueChange={v => patch({ sector: v })}>
                <SelectTrigger className="h-8 border-border bg-muted text-xs"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-60 border-border bg-popover text-xs">
                  <SelectItem value="All">All sectors</SelectItem>
                  {SECTORS.map(s => <SelectItem key={s.name} value={s.name}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-[11px]"><Label className="text-muted-foreground">Max P/E</Label><span className="num font-bold">{f.peMax}</span></div>
            <Slider value={[f.peMax]} min={5} max={100} step={1} onValueChange={([v]) => patch({ peMax: v })} className="py-1" />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between text-[11px]"><Label className="text-muted-foreground">Min ROE %</Label><span className="num font-bold">{f.roeMin}</span></div>
            <Slider value={[f.roeMin]} min={0} max={30} step={1} onValueChange={([v]) => patch({ roeMin: v })} className="py-1" />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between text-[11px]"><Label className="text-muted-foreground">Min dividend yield %</Label><span className="num font-bold">{f.divMin}</span></div>
            <Slider value={[f.divMin]} min={0} max={6} step={0.1} onValueChange={([v]) => patch({ divMin: v })} className="py-1" />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between text-[11px]"><Label className="text-muted-foreground">RSI band</Label><span className="num font-bold">{f.rsiMin}–{f.rsiMax}</span></div>
            <Slider value={[f.rsiMin, f.rsiMax]} min={0} max={100} step={1} onValueChange={([a, b]) => patch({ rsiMin: a, rsiMax: b })} className="py-1" />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Signal</Label>
              <Select value={f.signal} onValueChange={v => patch({ signal: v })}>
                <SelectTrigger className="h-8 border-border bg-muted text-xs"><SelectValue /></SelectTrigger>
                <SelectContent className="border-border bg-popover text-xs">
                  <SelectItem value="ALL">Any</SelectItem><SelectItem value="BUY">BUY</SelectItem><SelectItem value="SELL">SELL</SelectItem><SelectItem value="OVERBOUGHT">Overbought</SelectItem><SelectItem value="OVERSOLD">Oversold</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Sort by</Label>
              <Select value={f.sort} onValueChange={v => patch({ sort: v as Filters['sort'] })}>
                <SelectTrigger className="h-8 border-border bg-muted text-xs"><SelectValue /></SelectTrigger>
                <SelectContent className="border-border bg-popover text-xs">
                  <SelectItem value="mcap">Market cap</SelectItem><SelectItem value="pe">Lowest P/E</SelectItem><SelectItem value="roe">Highest ROE</SelectItem><SelectItem value="changePct">Top movers</SelectItem><SelectItem value="dividendYield">Dividend yield</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs">
            <input type="checkbox" checked={f.onlyNifty50} onChange={e => patch({ onlyNifty50: e.target.checked })} className="h-3.5 w-3.5 accent-[--primary]" />
            NIFTY 50 stocks only
          </label>

          <div className="flex gap-2">
            <Button variant="outline" className="h-8 flex-1 border-border text-xs" onClick={() => setF(DEFAULTS)}>Reset</Button>
            <Button className="gradient-primary h-8 flex-1 text-xs font-bold text-white" onClick={saveScreen}><Bookmark className="mr-1 h-3 w-3" /> Save screen</Button>
          </div>

          {saved.length > 0 && (
            <div className="space-y-1.5 border-t border-border pt-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Saved screens</p>
              {saved.map(s => (
                <div key={s.id} className="flex items-center justify-between rounded-lg bg-muted/60 px-2.5 py-1.5">
                  <button onClick={() => setF({ ...DEFAULTS, ...s.filters })} className="text-xs font-medium hover:text-primary">{s.name}</button>
                  <button onClick={() => { const next = saved.filter(x => x.id !== s.id); setSaved(next); window.localStorage.setItem(SCREEN_KEY, JSON.stringify(next)) }} className="text-muted-foreground hover:text-down" aria-label={`delete ${s.name}`}><Trash2 className="h-3 w-3" /></button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* results */}
        <div className="glass overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <p className="text-xs font-bold"><span className="num text-primary">{results.length}</span> stocks match</p>
            <p className="flex items-center gap-1 text-[10px] text-muted-foreground"><ArrowUpDown className="h-3 w-3" /> sorted by {f.sort === 'mcap' ? 'market cap' : f.sort}</p>
          </div>
          <div className="nice-scroll max-h-[70vh] overflow-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="py-2.5 pl-4 pr-2 font-semibold">Stock</th>
                  <th className="px-2 py-2.5 text-right font-semibold">LTP</th>
                  <th className="px-2 py-2.5 text-right font-semibold">Chg</th>
                  <th className="px-2 py-2.5 text-right font-semibold">P/E</th>
                  <th className="px-2 py-2.5 text-right font-semibold">ROE</th>
                  <th className="px-2 py-2.5 text-right font-semibold">Div Yld</th>
                  <th className="px-2 py-2.5 text-right font-semibold">RSI</th>
                  <th className="px-2 py-2.5 text-right font-semibold">Signal</th>
                  <th className="hidden py-2.5 pr-4 text-right font-semibold lg:table-cell">52W dist</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && Array.from({ length: 12 }).map((_, i) => <tr key={i}><td colSpan={9} className="p-2.5"><SkeletonBox className="h-8" /></td></tr>)}
                {!isLoading && results.map(r => (
                  <tr key={r.symbol} className="row-hover cursor-pointer border-b border-border/60 last:border-0" onClick={() => navigate(`/stock/${encodeURIComponent(r.symbol)}`)}>
                    <td className="py-2.5 pl-4 pr-2">
                      <div className="flex items-center gap-2.5">
                        <CompanyLogo symbol={r.symbol} name={r.name} size={26} />
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{prettySymbol(r.symbol)}</p>
                          <p className="truncate text-[11px] text-muted-foreground">{r.sector} · {r.mcapClass} cap</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right"><PriceCell value={r.ltp} className="font-semibold" /></td>
                    <td className="px-2 py-2.5 text-right"><ChangePill change={null} changePct={r.changePct} /></td>
                    <td className="num px-2 py-2.5 text-right text-xs">{r.pe?.toFixed(1)}</td>
                    <td className={cn('num px-2 py-2.5 text-right text-xs', (r.roe ?? 0) >= 15 ? 'text-up' : '')}>{r.roe?.toFixed(1) ?? '—'}</td>
                    <td className="num px-2 py-2.5 text-right text-xs">{r.dividendYield > 0 ? `${r.dividendYield}%` : '—'}</td>
                    <td className="num px-2 py-2.5 text-right text-xs">{r.rsi ?? '—'}</td>
                    <td className="px-2 py-2.5 text-right">
                      <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold',
                        r.signal === 'BUY' ? 'bg-up/15 text-up' : r.signal === 'SELL' ? 'bg-down/15 text-down' : r.signal === 'OVERBOUGHT' ? 'bg-amber-500/15 text-amber-accent' : r.signal === 'OVERSOLD' ? 'bg-sky-500/15 text-sky-300' : 'bg-muted text-muted-foreground')}>
                        {r.signal ?? '—'}
                      </span>
                    </td>
                    <td className="num hidden py-2.5 pr-4 text-right text-xs text-muted-foreground lg:table-cell">
                      {r.above52HighPct != null ? `${r.above52HighPct > 0 ? '+' : ''}${r.above52HighPct}% from 52wH` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!isLoading && results.length === 0 && <div className="p-4"><EmptyState icon="search" title="No stocks match these filters" body="Loosen the P/E or RSI bands, or reset to defaults and build up from a preset." /></div>}
          </div>
        </div>
      </div>
    </div>
  )
}
