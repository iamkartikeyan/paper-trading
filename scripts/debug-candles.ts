/** Debug: why do candles fail for plain NSE symbols like RELIANCE? */
import { YahooFinanceProvider, HybridProvider } from '../src/lib/shared/providers/market-data'

const y = new YahooFinanceProvider()
for (const sym of ['RELIANCE', 'RELIANCE.NS', 'TCS', 'AAPL']) {
  try {
    const c = await y.getCandles(sym, '1D')
    console.log(`yahoo ${sym}: OK ${c.length} candles`)
  } catch (e: any) {
    console.log(`yahoo ${sym}: FAIL ${e?.code ?? ''} ${e?.message}`)
  }
}

const h = new HybridProvider(new YahooFinanceProvider())
for (const sym of ['RELIANCE', 'TCS']) {
  try {
    const c = await h.getCandles(sym, '1D')
    console.log(`hybrid ${sym}: OK ${c.length} candles`)
  } catch (e: any) {
    console.log(`hybrid ${sym}: FAIL ${e?.code ?? ''} ${e?.message}`)
  }
}
process.exit(0)
