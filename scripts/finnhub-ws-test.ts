/** Quick Finnhub WS auth check: connect, subscribe, print what arrives. */
const KEY = process.env.FINNHUB_API_KEY ?? 'dc03j8pr01qgh2a7mu30dc03j8pr01qgh2a7mu3g'
const ws = new WebSocket(`wss://ws.finnhub.io?token=${KEY}`)
let done = false
ws.onopen = () => {
  console.log('WS OPEN')
  ws.send(JSON.stringify({ type: 'subscribe', symbol: 'AAPL' }))
  ws.send(JSON.stringify({ type: 'subscribe', symbol: 'MSFT' }))
}
ws.onmessage = (ev: MessageEvent) => console.log('MSG:', String(ev.data).slice(0, 200))
ws.onerror = e => console.log('WS ERROR:', e instanceof Error ? e.message : 'unknown')
ws.onclose = e => {
  console.log('WS CLOSE code=', (e as CloseEvent).code, 'reason=', (e as CloseEvent).reason)
  done = true
  process.exit(0)
}
setTimeout(() => {
  if (!done) {
    console.log('TIMEOUT — no close (connection alive)')
    process.exit(0)
  }
}, 8000)
