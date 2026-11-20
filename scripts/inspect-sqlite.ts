import Database from 'bun:sqlite'
const db = new Database('/home/z/my-project/db/custom.db', { readonly: true })
const tables = ['User','RefreshToken','Portfolio','Holding','Order','Trade','LedgerEntry','Watchlist','WatchlistItem','OhlcvData','PortfolioSnapshot','PriceAlert','NewsCache','Instrument']
for (const t of tables) {
  const row = db.query(`SELECT * FROM "${t}" LIMIT 1`).get() as Record<string, unknown> | null
  if (!row) { console.log(`${t}: (empty)`); continue }
  const types = Object.entries(row).map(([k,v]) => `${k}:${v===null?'null':typeof v}${typeof v==='string'&&/^\d{4}-\d{2}-\d{2}|^\d{10,}$/.test(v)?'@dt':''}`).join(' ')
  console.log(`${t} → ${types.slice(0,300)}`)
}
console.log('MarketPrice exists?', db.query(`SELECT name FROM sqlite_master WHERE type='table' AND name='MarketPrice'`).get() !== undefined)
for (const t of tables) {
  console.log(t, db.query(`SELECT COUNT(*) c FROM "${t}"`).get())
}
