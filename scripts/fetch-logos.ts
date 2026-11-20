/**
 * fetch-logos.ts — download real company logos for every symbol in
 * LOGO_DOMAINS into public/logos/{SYMBOL}.png so they are served locally
 * (instant, offline-proof, no CDN dependency).
 *
 * Sources tried in order:
 *   1. Google faviconV2 (gstatic) — PNG, up to 128px
 *   2. DuckDuckGo ip3 icons    — PNG/ICO
 *   3. (Clearbit at runtime — end-user fallback if a local file is missing)
 *
 * Run: bun scripts/fetch-logos.ts
 */
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { LOGO_DOMAINS } from '../src/lib/shared/logo-domains'

const OUT_DIR = `${import.meta.dir}/../public/logos`
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'

const sources = (domain: string) => [
  `https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://${domain}&size=128`,
  `https://icons.duckduckgo.com/ip3/${domain}.ico`,
  `https://www.google.com/s2/favicons?domain=${domain}&sz=128`,
]

function isImage(buf: Buffer): boolean {
  if (buf.length < 300) return false
  // PNG / JPEG / GIF / ICO / WEBP magic bytes
  if (buf[0] === 0x89 && buf[1] === 0x50) return true // PNG
  if (buf[0] === 0xff && buf[1] === 0xd8) return true // JPEG
  if (buf[0] === 0x47 && buf[1] === 0x49) return true // GIF
  if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01) return true // ICO
  if (buf.slice(8, 12).toString('ascii') === 'WEBP') return true // WEBP
  return false
}

async function fetchOne(symbol: string, domain: string): Promise<{ ok: boolean; bytes: number; note?: string }> {
  const slug = symbol.replace(/[^A-Za-z0-9]/g, '-')
  if (existsSync(`${OUT_DIR}/${slug}.png`)) return { ok: true, bytes: -1, note: 'exists' } // skip — keep existing (incl. pass-2 upgrades)
  for (const url of sources(domain)) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(12_000) })
      if (!res.ok) continue
      const buf = Buffer.from(await res.arrayBuffer())
      if (!isImage(buf)) continue
      await writeFile(`${OUT_DIR}/${symbol}.png`, buf)
      return { ok: true, bytes: buf.length }
    } catch {
      /* try next source */
    }
  }
  return { ok: false, bytes: 0, note: 'all sources failed' }
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  const entries = Object.entries(LOGO_DOMAINS)
  console.log(`Fetching ${entries.length} company logos → public/logos/`)

  let ok = 0
  const failed: Array<[string, string]> = []
  const CONCURRENCY = 12

  for (let i = 0; i < entries.length; i += CONCURRENCY) {
    const batch = entries.slice(i, i + CONCURRENCY)
    const results = await Promise.all(batch.map(([sym, dom]) => fetchOne(sym, dom)))
    results.forEach((r, j) => {
      const [sym, dom] = batch[j]
      if (r.ok) {
        ok++
        if (r.bytes < 1200) console.log(`  ⚠ ${sym.padEnd(14)} ${dom.padEnd(24)} small (${r.bytes}b)`)
      } else {
        failed.push([sym, dom])
        console.log(`  ✗ ${sym.padEnd(14)} ${dom}`)
      }
    })
    await new Promise(r => setTimeout(r, 350))
  }

  console.log(`\nDone: ${ok}/${entries.length} logos downloaded.`)
  if (failed.length > 0) {
    console.log(`Failed (${failed.length}):`)
    for (const [s, d] of failed) console.log(`  ${s} (${d})`)
  }

  // verify a few files are readable
  for (const sym of ['AAPL', 'MSFT', 'RELIANCE', 'TCS']) {
    if (existsSync(`${OUT_DIR}/${sym}.png`)) {
      const b = await readFile(`${OUT_DIR}/${sym}.png`)
      console.log(`verify ${sym}: ${b.length} bytes`)
    }
  }
}

main()
