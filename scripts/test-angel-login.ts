/**
 * Standalone Angel One SmartAPI login + WebSocket tick test.
 * Verifies: TOTP generation → generateSession → WebSocketV2 connect → real ticks.
 * Run: cd /home/z/my-project && bun scripts/test-angel-login.ts
 */
import crypto from 'crypto'

// Load .env manually (bun doesn't auto-load for scripts run outside project root convention)
import fs from 'fs'
for (const line of fs.readFileSync('/home/z/my-project/.env', 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+)\s*$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
}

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
function generateTotp(secretBase32: string, step = 30, digits = 6): string {
  const key = base32Decode(secretBase32)
  const counter = Math.floor(Date.now() / 1000 / step)
  const buf = Buffer.alloc(8)
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0)
  buf.writeUInt32BE(counter >>> 0, 4)
  const hmac = crypto.createHmac('sha1', key).update(buf).digest()
  const off = hmac[hmac.length - 1] & 0xf
  const code = (((hmac[off] & 0x7f) << 24) | (hmac[off + 1] << 16) | (hmac[off + 2] << 8) | hmac[off + 3]) % 10 ** digits
  return String(code).padStart(digits, '0')
}

async function main() {
  const apiKey = process.env.ANGEL_API_KEY!
  const clientCode = process.env.ANGEL_CLIENT_CODE!
  const pin = process.env.ANGEL_PIN!
  const totpSecret = process.env.ANGEL_TOTP_SECRET!

  console.log(`[test] credentials present: apiKey=${!!apiKey} clientCode=${!!clientCode} pin=${!!pin} totpSecret=${!!totpSecret}`)
  const totp = generateTotp(totpSecret)
  console.log(`[test] TOTP generated: ${totp} (6 digits, current 30s window)`)

  const { SmartAPI, WebSocketV2 } = await import('smartapi-javascript')
  const smartApi = new SmartAPI({ api_key: apiKey })

  console.log('[test] calling generateSession…')
  const session = await smartApi.generateSession(clientCode, pin, generateTotp(totpSecret))
  const data = session?.data ?? session
  if (!data?.jwtToken) throw new Error('no jwtToken in session response: ' + JSON.stringify(session).slice(0, 300))
  console.log('[test] LOGIN OK — jwtToken received (len ' + String(data.jwtToken).length + '), feedToken present:', !!data.feedToken)

  // profile check (confirms session valid)
  try {
    const profile = await smartApi.getProfile(data.refreshToken)
    console.log('[test] PROFILE OK —', JSON.stringify(profile?.data?.name ?? profile?.data?.clientcode ?? 'profile fetched'))
  } catch (e) {
    console.log('[test] profile check skipped:', e instanceof Error ? e.message : e)
  }

  // WebSocket connect + subscribe a few tokens (SBIN=3045, RELIANCE=2885, TCS=11536, INFY=1594)
  const ws = new WebSocketV2({
    jwttoken: data.jwtToken,
    apikey: apiKey,
    clientcode: clientCode,
    feedtype: data.feedToken,
  })
  console.log('[test] connecting WebSocketV2…')
  await ws.connect()
  console.log('[test] WS CONNECTED')

  let tickCount = 0
  ws.on('tick', (t: Record<string, unknown>) => {
    tickCount++
    if (tickCount <= 8) {
      const token = String(t['token'] ?? '').replace(/"/g, '')
      const ltp = Number(t['last_traded_price']) / 100
      console.log(`[test] TICK #${tickCount} token=${token} ltp=₹${ltp}`)
    }
  })
  ws.on('error', (e: unknown) => console.log('[test] ws error:', e instanceof Error ? e.message : e))
  ws.on('close', () => console.log('[test] ws closed'))

  ws.fetchData({
    correlationID: 'tsim-test',
    action: 1,
    mode: 1,
    exchangeType: 1,
    tokens: ['3045', '2885', '11536', '1594'],
  })
  console.log('[test] subscribed SBIN/RELIANCE/TCS/INFY — waiting 25s for ticks…')
  await new Promise(r => setTimeout(r, 25_000))
  console.log(`[test] DONE — received ${tickCount} ticks ${tickCount > 0 ? '✓ ANGEL FEED WORKING' : '(0 ticks — may be market closed; check exchange hours)'}`)
  try { ws.close() } catch {}
  process.exit(0)
}

main().catch(err => {
  console.error('[test] FAILED:', err instanceof Error ? err.message : err)
  if (err instanceof Error && err.message) {
    // Angel error payloads often carry code — surface it
    console.error('[test] full error:', JSON.stringify(err, Object.getOwnPropertyNames(err)).slice(0, 500))
  }
  process.exit(1)
})
