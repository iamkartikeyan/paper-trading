/**
 * fetch-logos-pass2.ts — quality + retry pass for company logos.
 *  - retries the failed symbols with direct site favicon paths
 *  - upgrades small favicons (<2KB) to apple-touch-icon (usually 180×180)
 * Run: bun scripts/fetch-logos-pass2.ts
 */
import { writeFile, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { LOGO_DOMAINS } from '../src/lib/shared/logo-domains'

const OUT_DIR = `${import.meta.dir}/../public/logos`
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'

export function logoSlug(symbol: string): string {
  return symbol.replace(/[^A-Za-z0-9]/g, '-')
}

function isImage(buf: Buffer): boolean {
  if (buf.length < 300) return false
  if (buf[0] === 0x89 && buf[1] === 0x50) return true
  if (buf[0] === 0xff && buf[1] === 0xd8) return true
  if (buf[0] === 0x47 && buf[1] === 0x49) return true
  if (buf[0] === 0x00 && buf[0 + 1] === 0x00 && buf[2] === 0x01) return true
  if (buf.slice(8, 12).toString('ascii') === 'WEBP') return true
  return false
}

async function tryUrl(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(12_000) })
    if (!res.ok) return null
    const buf = Buffer.from(await res.arrayBuffer())
    return isImage(buf) ? buf : null
  } catch {
    return null
  }
}

async function main() {
  const entries = Object.entries(LOGO_DOMAINS)
  let upgraded = 0
  let recovered = 0
  const stillFailed: string[] = []

  for (const [symbol, domain] of entries) {
    const file = `${OUT_DIR}/${logoSlug(symbol)}.png`
    const exists = existsSync(file)
    let size = 0
    if (exists) size = (await stat(file)).size

    const needsRetry = !exists
    const needsUpgrade = exists && size < 2500

    if (!needsRetry && !needsUpgrade) continue

    const candidates = [
      `https://${domain}/apple-touch-icon.png`,
      `https://www.${domain}/apple-touch-icon.png`,
      `https://${domain}/favicon.ico`,
      `https://www.${domain}/favicon.ico`,
      `https://${domain}/favicon.png`,
      `https://www.${domain}/favicon.png`,
      `https://${domain}/apple-touch-icon-precomposed.png`,
      `https://icons.duckduckgo.com/ip3/${domain}.ico`,
    ]

    let best: Buffer | null = null
    for (const url of candidates) {
      const buf = await tryUrl(url)
      if (buf && (!best || buf.length > best.length)) best = buf
      if (best && best.length > 3000) break // good enough, stop
    }

    if (best && (!exists || best.length > size)) {
      await writeFile(file, best)
      if (needsRetry) { recovered++; console.log(`  ✓ recovered ${symbol.padEnd(14)} (${best.length}b)`) }
      else { upgraded++; console.log(`  ↑ upgraded ${symbol.padEnd(14)} ${size}b → ${best.length}b`) }
    } else if (needsRetry) {
      stillFailed.push(symbol)
    }
  }

  console.log(`\nPass 2 done: recovered ${recovered}, upgraded ${upgraded}`)
  if (stillFailed.length) console.log(`Still missing (${stillFailed.length}): ${stillFailed.join(', ')}`)
}

main()
