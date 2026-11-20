/**
 * Verify every NSE universe symbol resolves to an Angel One token.
 * Uses the already-downloaded /tmp/scrip.json.
 */
import json from '/tmp/scrip.json'
import { NSE_UNIVERSE } from '../src/lib/shared/universe'

const SERIES_RE = /-(EQ|BE|BZ|SM|ST|SG|IL|IQ|IV|IS|GS|GF|RE|RR|RP|W\d|WE|WF|WG|WH|WI|WJ|WK|WL|WM|WN|WO|WP|WQ|WR|X[0-9A-Z]|Y[0-9A-Z])$/i

const tokenMap = new Map<string, string>()
for (const s of json as any[]) {
  const seg = s.exch_seg ?? s.exchSeg
  if (seg !== 'NSE') continue
  if (s.instrumenttype && s.instrumenttype !== '' && s.instrumenttype !== 'EQ') continue
  const base = s.symbol.replace(SERIES_RE, '')
  if (!tokenMap.has(base)) tokenMap.set(base, s.token)
}
console.log('token map size:', tokenMap.size)

const missing: string[] = []
const found: Array<[string, string]> = []
for (const sym of NSE_UNIVERSE) {
  const base = sym.replace(/\.NS$/i, '')
  const t = tokenMap.get(base)
  if (t) found.push([base, t])
  else missing.push(base)
}
console.log(`resolved: ${found.length}/${NSE_UNIVERSE.length}`)
console.log('sample resolved:', found.slice(0, 12).map(([b, t]) => `${b}→${t}`).join(', '))
if (missing.length) console.log('MISSING:', missing.join(', '))
else console.log('ALL SYMBOLS MAPPED ✓')
