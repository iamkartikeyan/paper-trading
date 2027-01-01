/**
 * Symbol → corporate domain map for real company logos (served via the
 * Clearbit Logo CDN). Symbols without an entry render a branded monogram
 * fallback, so every row always shows a visual identity — never a blank box.
 */

export const LOGO_DOMAINS: Record<string, string> = {
  // ---- Financial Services ----
  HDFCBANK: 'hdfcbank.com',
  ICICIBANK: 'icicibank.com',
  SBIN: 'sbi.co.in',
  KOTAKBANK: 'kotak.com',
  AXISBANK: 'axisbank.com',
  INDUSINDBK: 'indusind.com',
  BANKBARODA: 'bankofbaroda.in',
  PNB: 'pnbindia.in',
  FEDERALBNK: 'federalbank.co.in',
  IDFCFIRSTB: 'idfcfirstbank.com',
  AUBANK: 'aubank.in',
  CHOLAFIN: 'cholamandalam.com',
  MUTHOOTFIN: 'muthootfinance.com',
  LICHSGFIN: 'lichousing.com',
  PFC: 'pfcindia.com',
  RECLTD: 'recindia.com',
  IRFC: 'irfc.co.in',
  HDFCLIFE: 'hdfclife.com',
  SBILIFE: 'sbilife.co.in',
  ICICIPRULI: 'iciciprulife.com',
  LICI: 'licindia.in',
  GICRE: 'gicre.in',
  STARHEALTH: 'starhealth.in',
  BAJAJFINSV: 'bajajfinserv.in',
  ANGELONE: 'angelone.in',
  BSE: 'bseindia.com',
  CDSL: 'cdslindia.com',
  MCX: 'mcxindia.com',
  CAMS: 'camsonline.com',
  NUVAMA: 'nuvama.com',
  // ---- Information Technology ----
  TCS: 'tcs.com',
  INFY: 'infosys.com',
  HCLTECH: 'hcltech.com',
  WIPRO: 'wipro.com',
  TECHM: 'techmahindra.com',
  LTIM: 'ltimindtree.com',
  PERSISTENT: 'persistent.com',
  COFORGE: 'coforge.com',
  MPHASIS: 'mphasis.com',
  KPITTECH: 'kpit.com',
  // ---- Energy ----
  RELIANCE: 'ril.com',
  ONGC: 'ongcindia.com',
  IOC: 'iocl.com',
  BPCL: 'bharatpetroleum.in',
  GAIL: 'gailonline.com',
  PETRONET: 'petronetlng.com',
  IGL: 'iglonline.net',
  ATGL: 'adanitotalgas.com',
  // ---- Auto ----
  MARUTI: 'marutisuzuki.com',
  TATAMOTORS: 'tatamotors.com',
  'M&M': 'mahindra.com',
  'BAJAJ-AUTO': 'bajajauto.com',
  EICHERMOT: 'eichermotors.com',
  HEROMOTOCO: 'heromotocorp.com',
  TVSMOTOR: 'tvsmotor.com',
  ASHOKLEY: 'ashokleyland.com',
  MOTHERSON: 'motherson.com',
  BOSCHLTD: 'bosch.in',
  TIINDIA: 'tubeinvestments.com',
  EXIDEIND: 'exideindustries.com',
  // ---- Healthcare ----
  SUNPHARMA: 'sunpharma.com',
  CIPLA: 'cipla.com',
  TORNTPHARM: 'torrentpharma.com',
  ZYDUSLIFE: 'zyduslife.com',
  LUPIN: 'lupin.com',
  AUROPHARMA: 'aurobindo.com',
  ALKEM: 'alkem.com',
  MANKIND: 'mankindpharma.com',
  APOLLOHOSP: 'apollohospitals.com',
  MAXHEALTH: 'maxhealthcare.in',
  POLYMED: 'polymedicure.com',
  // ---- Consumer ----
  HINDUNILVR: 'hul.co.in',
  ITC: 'itcportal.com',
  NESTLEIND: 'nestle.in',
  BRITANNIA: 'britannia.co.in',
  DABUR: 'dabur.com',
  MARICO: 'marico.com',
  TATACONSUM: 'tataconsumer.com',
  VBL: 'varunbeverages.com',
  COLPAL: 'colgate.com',
  // ---- Metals & Mining ----
  TATASTEEL: 'tatasteel.com',
  JSWSTEEL: 'jsw.in',
  JSWENERGY: 'jsw.in',
  HINDALCO: 'hindalco.com',
  JINDALSTEL: 'jindalsteelpower.com',
  SAIL: 'sail.co.in',
  NMDC: 'nmdc.co.in',
  NATIONALUM: 'nalcoindia.com',
  HINDZINC: 'hindustanzinc.com',
  // ---- Construction / Cement ----
  LT: 'larsentoubro.com',
  ULTRACEMCO: 'ultratechcement.com',
  GRASIM: 'grasim.com',
  SHREECEM: 'shreecement.com',
  AMBUJACEM: 'ambujacements.com',
  ACC: 'acclimited.com',
  DALBHARAT: 'dalmiabharat.com',
  JKCEMENT: 'jkcement.com',
  ADANIENT: 'adani.com',
  ADANIPORTS: 'adaniports.com',
  GMRAIRPORT: 'gmrgroup.in',
  IRB: 'irb.co.in',
  // ---- Utilities / Power ----
  NTPC: 'ntpc.co.in',
  POWERGRID: 'powergrid.in',
  TATAPOWER: 'tatapower.com',
  ADANIPOWER: 'adanipower.com',
  NHPC: 'nhpcindia.com',
  SJVN: 'sjvn.nic.in',
  TORNTPOWER: 'torrentpower.com',
  SUZLON: 'suzlon.com',
  INOXWIND: 'inoxwind.com',
  // ---- Telecom ----
  BHARTIARTL: 'airtel.com',
  INDUSTOWER: 'industowers.com',
  TATACOMM: 'tatacommunications.com',
  // ---- Consumer Tech / Retail ----
  TITAN: 'titancompany.in',
  TRENT: 'trent.in',
  DMART: 'dmartindia.com',
  ZOMATO: 'zomato.com',
  NYKAA: 'nykaa.com',
  JUBLFOOD: 'jubilantfoodworks.com',
  POLICYBZR: 'policybazaar.com',
  PAYTM: 'paytm.com',
  // ---- Consumer Durables ----
  ASIANPAINT: 'asianpaints.com',
  PIDILITIND: 'pidilite.com',
  HAVELLS: 'havells.com',
  VOLTAS: 'voltas.com',
  CROMPTON: 'crompton.co.in',
  POLYCAB: 'polycab.com',
  SYMPHONY: 'symphonylimited.com',
  WHIRLPOOL: 'whirlpoolindia.com',
  // ---- Real Estate ----
  DLF: 'dlf.in',
  GODREJPROP: 'godrejproperties.com',
  OBEROIRLTY: 'oberoirealty.com',
  PRESTIGE: 'prestigeconstructions.com',
  LODHA: 'lodhagroup.com',
  // ---- Chemicals ----
  SRF: 'srf.com',
  PIIND: 'piind.com',
  UPL: 'upl-ltd.com',
  DEEPAKNTR: 'deepaknitrite.com',
  AARTIIND: 'aarti-industries.com',
  TATACHEM: 'tatachemicals.com',
  ATUL: 'atul.co.in',
  NAVINFLUOR: 'navinfluor.com',
  // ---- Defence ----
  HAL: 'hal-india.co.in',
  BEL: 'bel-india.in',
  MAZDOCK: 'mazagondock.in',
  PARAS: 'parasdefence.com',
  BDL: 'bdlindia.gov.in',
  COCHINSHIP: 'cochinshipyard.com',
  DATAPATTNS: 'datapatternsindia.com',
  // ---- Pharma & FMCG extras ----
  DRREDDY: 'drreddys.com',
  DIVISLAB: 'divislabs.com',
  GODREJCP: 'godrejconsumer.com',
  PATANJALI: 'patanjaliayurved.net',
  PGHH: 'pg.com',
  // ---- Financials & services extras ----
  BAJFINANCE: 'bajajfinserv.in',
  SHRIRAMFIN: 'shriramfinance.in',
  IRCTC: 'irctc.co.in',
  CONCOR: 'concorindia.com',
  RVNL: 'rvnl.org',
  DELHIVERY: 'delhivery.com',
  BLUEDART: 'bluedart.com',
  // ---- Consumer, media & industrials extras ----
  VEDL: 'vedanta.co.in',
  NCC: 'nccindia.com',
  IDEA: 'ideacellular.com',
  DEVYANI: 'devyaniintl.com',
  DIXON: 'dixoninfo.com',
  PHOENIXLTD: 'phoenixmarketcity.com',
  INDIGO: 'goindigo.in',
  PVRINOX: 'pvrcinemas.com',
  SUNTV: 'suntv.in',
  ZEEL: 'zeeenterprise.com',
  NAZARA: 'nazara.com',
  TITAGARH: 'titagarh.in',
  TRIDENT: 'tridentindia.com',
  PAGEIND: 'pageindustries.com',
  JKPAPER: 'jkpaper.com',
  KRBL: 'krblindia.com',
  LTFOODS: 'ltfoods.in',
  GBFOODS: 'eatgbfoods.com',
  // ---- US mega-caps ----
  AAPL: 'apple.com',
  MSFT: 'microsoft.com',
  GOOGL: 'google.com',
  AMZN: 'amazon.com',
  NVDA: 'nvidia.com',
  TSLA: 'tesla.com',
  META: 'meta.com',
  NFLX: 'netflix.com',
  AMD: 'amd.com',
  INTC: 'intel.com',
  JPM: 'jpmorgan.com',
  // ---- IPO pipeline ----
  TATACAPITAL: 'tatacapital.com',
  WEWORKINDIA: 'wework.co.in',
  STUDDSACCESSORIES: 'studds.com',
  AVANSEFINANCIAL: 'avanse.com',
  PHYSICSWALLAH: 'pw.live',
  ATHERENERGY: 'atherenergy.com',
  ETERNALZOMATO: 'zomato.com',
  SURAKSHADIAGNOSTIC: 'surakshanet.com',
}

/** Deterministic brand colour for monogram fallbacks (no purple family). */
const PALETTE = [
  'from-emerald-700 to-teal-800',
  'from-teal-700 to-emerald-800',
  'from-amber-700 to-orange-800',
  'from-rose-700 to-red-800',
  'from-sky-700 to-blue-800',
  'from-green-700 to-emerald-800',
  'from-cyan-700 to-teal-800',
  'from-orange-700 to-amber-800',
]

export function brandClass(symbol: string): string {
  let h = 0
  for (let i = 0; i < symbol.length; i++) h = (h * 31 + symbol.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}

/**
 * Canonical lookup key for a trading symbol: strips exchange suffixes so
 * "RELIANCE.NS", "RELIANCE.BO" and "RELIANCE" all resolve to "RELIANCE".
 * Index (^NSEI) and FX (=X) symbols pass through untouched.
 */
export function companyKey(symbol: string): string {
  return symbol.replace(/\.(NS|BO|BSE)$/i, '')
}

/** Filename-safe slug for the local logo pack (public/logos/{slug}.png). */
export function logoSlug(symbol: string): string {
  return symbol.replace(/[^A-Za-z0-9]/g, '-')
}

/** Logo lookup: local pack path first, Clearbit domain as the CDN fallback. */
export function logoSources(symbol: string): { slug: string; domain?: string } {
  const key = companyKey(symbol)
  return { slug: logoSlug(key), domain: LOGO_DOMAINS[key] }
}
