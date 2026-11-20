/**
 * Dump raw SmartAPI tick objects to see exact field names/shapes.
 */
import fs from 'fs'
for (const line of fs.readFileSync('/home/z/my-project/.env', 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+)\s*$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
}
import crypto from 'crypto'
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
function base32Decode(input: string): Buffer {
  const clean = input.replace(/=+$/, '').toUpperCase().replace(/\s/g, '')
  let bits = 0, value = 0
  const out: number[] = []
  for (const ch of clean) {
    const idx = B32.indexOf(ch)
    if (idx === -1) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8 }
  }
  return Buffer.from(out)
}
function generateTotp(secretBase32: string): string {
  const key = base32Decode(secretBase32)
  const counter = Math.floor(Date.now() / 1000 / 30)
  const buf = Buffer.alloc(8)
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0)
  buf.writeUInt32BE(counter >>> 0, 4)
  const hmac = crypto.createHmac('sha1', key).update(buf).digest()
  const off = hmac[hmac.length - 1] & 0xf
  const code = (((hmac[off] & 0x7f) << 24) | (hmac[off + 1] << 16) | (hmac[off + 2] << 8) | hmac[off + 3]) % 10 ** 6
  return String(code).padStart(6, '0')
}

async function main() {
  const { SmartAPI, WebSocketV2 } = await import('smartapi-javascript')
  const smartApi = new SmartAPI({ api_key: process.env.ANGEL_API_KEY! })
  const session = await smartApi.generateSession(process.env.ANGEL_CLIENT_CODE!, process.env.ANGEL_PIN!, generateTotp(process.env.ANGEL_TOTP_SECRET!))
  const data = session?.data ?? session
  const ws = new WebSocketV2({
    jwttoken: data.jwtToken,
    apikey: process.env.ANGEL_API_KEY!,
    clientcode: process.env.ANGEL_CLIENT_CODE!,
    feedtype: data.feedToken,
  })
  await ws.connect()
  let n = 0
  ws.on('tick', (t: unknown) => {
    n++
    if (n <= 5) console.log(`RAW TICK ${n}:`, JSON.stringify(t, (k, v) => (typeof v === 'bigint' ? v.toString() : v))?.slice(0, 1200))
  })
  ws.fetchData({ correlationID: 'dbg', action: 1, mode: 1, exchangeType: 1, tokens: ['3045', '2885', '11536', '1594'] })
  await new Promise(r => setTimeout(r, 20_000))
  console.log(`total ticks: ${n}`)
  try { ws.close() } catch {}
  process.exit(0)
}
main().catch(e => { console.error('FAIL:', e instanceof Error ? e.message : e); process.exit(1) })
