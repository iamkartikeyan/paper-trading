/**
 * Generates src/lib/seed-snapshot.json — a real-price snapshot from the engine cache.
 * The client hydrates from this INSTANTLY on load, so the site never renders empty.
 * API routes also use it as the last-resort fallback. Run: bun run scripts/gen-seed-snapshot.ts
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ENGINE = 'http://127.0.0.1:3103'
const TOKEN = process.env.INTERNAL_API_TOKEN ?? 'tsim_internal_7k2m9x4q'

async function get(path: string): Promise<any> {
  const res = await fetch(`${ENGINE}${path}`, { headers: { 'X-Internal-Token': TOKEN } })
  if (!res.ok) throw new Error(`${path} → ${res.status}`)
  return res.json()
}

async function main() {
  const status = await get('/internal/status')
  const symbols: string[] = status.activeSymbols ?? []
  const wanted = symbols.filter((s: string) => !s.startsWith('^')).slice(0, 220)
  const indicesWanted = symbols.filter((s: string) => s.startsWith('^')).slice(0, 12)

  const slim = (t: any) => ({
    symbol: t.symbol,
    ltp: t.ltp,
    change: t.change,
    changePct: t.changePct,
    prevClose: t.prevClose,
    open: t.open,
    dayHigh: t.dayHigh,
    dayLow: t.dayLow,
    volume: t.volume,
    ts: t.ts,
    source: t.source,
    ...(t.name ? { name: t.name } : {}),
    ...(t.marketCap != null ? { marketCap: t.marketCap } : {}),
  })

  const [q, idx] = await Promise.all([
    get(`/internal/quotes?symbols=${encodeURIComponent(wanted.join(','))}`),
    get(`/internal/quotes?symbols=${encodeURIComponent(indicesWanted.join(','))}`),
  ])

  const quotes: Record<string, any> = {}
  for (const t of q.ticks ?? []) quotes[t.symbol] = slim(t)
  const indices = (idx.ticks ?? []).map(slim).filter((t: any) => t.ltp)

  const payload = { generatedAt: new Date().toISOString(), quality: status.quality, indices, quotes }
  const out = join(import.meta.dir, '..', 'src', 'lib', 'seed-snapshot.json')
  writeFileSync(out, JSON.stringify(payload))
  const kb = Math.round(JSON.stringify(payload).length / 1024)
  console.log(`seed snapshot written: ${Object.keys(quotes).length} quotes, ${indices.length} indices, ${kb}KB → ${out}`)
}

main().catch(e => {
  console.error('FAILED:', e.message)
  process.exit(1)
})
