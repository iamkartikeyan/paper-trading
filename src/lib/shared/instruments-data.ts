/**
 * TradeSim Pro — instrument universe with full company metadata.
 * 130+ NSE companies + US mega-caps + indices + ETFs.
 * Prices/mcaps are realistic anchors as of late 2026; everything else
 * (candles, ticks, fundamentals) is derived deterministically from these.
 */

export interface CompanyInfo {
  symbol: string // Yahoo-style e.g. RELIANCE.NS
  name: string
  sector: string
  industry: string
  /** anchor LTP in ₹ */
  basePrice: number
  /** market cap in ₹ crore */
  mcapCr: number
  /** annualised volatility */
  vol: number
  pe: number
  pb: number
  promoterPct: number
  fiiPct: number
  diiPct: number
  divYield: number
  beta: number
  isNifty50: boolean
  mcapClass: 'LARGE' | 'MID' | 'SMALL'
  exchange: 'NSE' | 'BSE' | 'NASDAQ' | 'NYSE'
  currency: 'INR' | 'USD'
}

type Row = [string, string, string, string, number, number, number, number, number, number, number, number, number, number, 0 | 1]

function classify(mcapCr: number): 'LARGE' | 'MID' | 'SMALL' {
  if (mcapCr >= 100000) return 'LARGE'
  if (mcapCr >= 25000) return 'MID'
  return 'SMALL'
}

/** [symbol, name, sector, industry, price, mcapCr, vol, pe, pb, promoter%, fii%, dii%, divYield%, beta, nifty50] */
const NSE_ROWS: Row[] = [
  // ---- Financial Services: Banks ----
  ['HDFCBANK', 'HDFC Bank Ltd', 'Financial Services', 'Banks', 1120, 1420000, 0.21, 20.5, 2.9, 0, 47, 32, 1.1, 0.92, 1],
  ['ICICIBANK', 'ICICI Bank Ltd', 'Financial Services', 'Banks', 1440, 1015000, 0.23, 18.2, 3.4, 0, 45, 39, 0.8, 1.05, 1],
  ['SBIN', 'State Bank of India', 'Financial Services', 'Banks', 940, 839000, 0.26, 9.1, 1.7, 57, 12, 25, 1.9, 1.18, 1],
  ['KOTAKBANK', 'Kotak Mahindra Bank Ltd', 'Financial Services', 'Banks', 2180, 386000, 0.22, 19.4, 2.8, 26, 34, 20, 0.5, 0.88, 1],
  ['AXISBANK', 'Axis Bank Ltd', 'Financial Services', 'Banks', 1230, 381000, 0.26, 13.8, 2.2, 8, 47, 32, 0.4, 1.12, 1],
  ['INDUSINDBK', 'IndusInd Bank Ltd', 'Financial Services', 'Banks', 880, 68500, 0.34, 11.2, 1.1, 16, 42, 27, 1.8, 1.25, 1],
  ['BANKBARODA', 'Bank of Baroda', 'Financial Services', 'Banks', 275, 142000, 0.29, 7.2, 1.0, 64, 10, 18, 3.1, 1.22, 0],
  ['PNB', 'Punjab National Bank', 'Financial Services', 'Banks', 120, 137000, 0.34, 8.4, 1.1, 71, 5, 16, 1.5, 1.28, 0],
  ['FEDERALBNK', 'Federal Bank Ltd', 'Financial Services', 'Banks', 225, 55200, 0.27, 10.6, 1.2, 0, 25, 48, 0.6, 1.02, 0],
  ['IDFCFIRSTB', 'IDFC FIRST Bank Ltd', 'Financial Services', 'Banks', 78, 59000, 0.38, 24.5, 1.4, 37, 20, 15, 0, 1.3, 0],
  ['AUBANK', 'AU Small Finance Bank Ltd', 'Financial Services', 'Banks', 720, 53500, 0.33, 25.8, 3.4, 22, 34, 20, 0.3, 1.15, 0],
  // ---- Financial Services: NBFC ----
  ['BAJFINANCE', 'Bajaj Finance Ltd', 'Financial Services', 'NBFC', 1180, 730000, 0.28, 31.2, 5.6, 55, 20, 12, 0.5, 1.22, 1],
  ['SHRIRAMFIN', 'Shriram Finance Ltd', 'Financial Services', 'NBFC', 680, 128000, 0.31, 13.4, 2.1, 25, 52, 12, 1.6, 1.28, 1],
  ['CHOLAFIN', 'Cholamandalam Investment & Finance', 'Financial Services', 'NBFC', 1620, 137000, 0.30, 26.5, 5.2, 50, 22, 16, 0.4, 1.24, 1],
  ['MUTHOOTFIN', 'Muthoot Finance Ltd', 'Financial Services', 'NBFC', 2350, 94000, 0.29, 16.8, 3.1, 73, 14, 6, 2.6, 1.05, 0],
  ['LICHSGFIN', 'LIC Housing Finance Ltd', 'Financial Services', 'NBFC', 620, 34000, 0.30, 10.4, 1.4, 45, 18, 22, 1.9, 1.2, 0],
  ['PFC', 'Power Finance Corporation Ltd', 'Financial Services', 'NBFC', 445, 147000, 0.32, 6.8, 1.3, 56, 17, 16, 3.8, 1.15, 1],
  ['RECLTD', 'REC Ltd', 'Financial Services', 'NBFC', 490, 129000, 0.33, 7.4, 1.6, 52, 20, 17, 3.4, 1.18, 1],
  ['IRFC', 'Indian Railway Finance Corporation', 'Financial Services', 'NBFC', 145, 190000, 0.38, 29, 3.6, 86, 1, 6, 1.2, 1.32, 0],
  // ---- Financial Services: Insurance & Capital Markets ----
  ['HDFCLIFE', 'HDFC Life Insurance Ltd', 'Financial Services', 'Insurance', 780, 168000, 0.25, 82, 9.5, 51, 29, 11, 0.3, 0.95, 1],
  ['SBILIFE', 'SBI Life Insurance Company', 'Financial Services', 'Insurance', 1780, 178000, 0.24, 74, 10.2, 55, 24, 13, 0.2, 0.9, 1],
  ['ICICIPRULI', 'ICICI Prudential Life Insurance', 'Financial Services', 'Insurance', 720, 103000, 0.27, 68, 8.4, 74, 14, 8, 0.4, 0.98, 0],
  ['LICI', 'Life Insurance Corporation of India', 'Financial Services', 'Insurance', 980, 620000, 0.28, 14.5, 9.8, 96, 1, 1, 0.9, 0.85, 1],
  ['GICRE', 'General Insurance Corporation of India', 'Financial Services', 'Insurance', 420, 74000, 0.32, 9.8, 1.5, 86, 2, 5, 1.7, 0.95, 0],
  ['STARHEALTH', 'Star Health & Allied Insurance', 'Financial Services', 'Insurance', 480, 28500, 0.34, 44, 5.6, 72, 12, 5, 0.2, 0.9, 0],
  ['BAJAJFINSV', 'Bajaj Finserv Ltd', 'Financial Services', 'Capital Markets', 2050, 327000, 0.27, 36, 4.9, 55, 12, 8, 0.4, 1.1, 1],
  ['ANGELONE', 'Angel One Ltd', 'Financial Services', 'Capital Markets', 2950, 27600, 0.42, 28.4, 7.8, 36, 17, 12, 0.4, 1.32, 0],
  ['BSE', 'BSE Ltd', 'Financial Services', 'Capital Markets', 2650, 35600, 0.48, 52, 14.2, 0, 12, 8, 0.6, 1.4, 0],
  ['CDSL', 'Central Depository Services (India)', 'Financial Services', 'Capital Markets', 1620, 34000, 0.46, 48, 12.6, 0, 15, 7, 0.5, 1.38, 0],
  ['MCX', 'Multi Commodity Exchange of India', 'Financial Services', 'Capital Markets', 7200, 36600, 0.45, 62, 18.4, 60, 12, 6, 0.4, 1.35, 0],
  ['CAMS', 'Computer Age Management Services', 'Financial Services', 'Capital Markets', 4400, 21400, 0.38, 42, 13.6, 0, 19, 9, 0.7, 0.95, 0],
  ['NUVAMA', 'Nuvama Wealth Management Ltd', 'Financial Services', 'Capital Markets', 620, 14700, 0.44, 28, 5.4, 0, 14, 11, 0.3, 1.3, 0],
  // ---- Information Technology ----
  ['TCS', 'Tata Consultancy Services Ltd', 'Information Technology', 'IT Services & Consulting', 3450, 1250000, 0.22, 27.4, 12.8, 72, 13, 9, 1.9, 0.86, 1],
  ['INFY', 'Infosys Ltd', 'Information Technology', 'IT Services & Consulting', 1560, 647000, 0.24, 26.2, 7.8, 15, 34, 28, 2.7, 0.88, 1],
  ['HCLTECH', 'HCL Technologies Ltd', 'Information Technology', 'IT Services & Consulting', 1680, 456000, 0.24, 25.8, 6.9, 61, 19, 12, 3.6, 0.9, 1],
  ['WIPRO', 'Wipro Ltd', 'Information Technology', 'IT Services & Consulting', 250, 261000, 0.26, 22.4, 3.4, 73, 8, 9, 0.9, 0.88, 1],
  ['TECHM', 'Tech Mahindra Ltd', 'Information Technology', 'IT Services & Consulting', 1520, 149000, 0.28, 38.2, 5.1, 35, 24, 21, 1.2, 1.0, 1],
  ['LTIM', 'LTIMindtree Ltd', 'Information Technology', 'IT Services & Consulting', 5400, 200000, 0.30, 32.6, 6.2, 68, 14, 9, 1.1, 0.98, 0],
  ['PERSISTENT', 'Persistent Systems Ltd', 'Information Technology', 'IT Services & Consulting', 5300, 82000, 0.36, 58, 12.4, 31, 22, 14, 0.8, 1.02, 0],
  ['COFORGE', 'Coforge Ltd', 'Information Technology', 'IT Services & Consulting', 2100, 70000, 0.38, 52, 9.8, 34, 24, 12, 0.6, 1.08, 0],
  ['MPHASIS', 'Mphasis Ltd', 'Information Technology', 'IT Services & Consulting', 2650, 50000, 0.32, 34, 6.8, 56, 20, 12, 1.9, 0.95, 0],
  ['KPITTECH', 'KPIT Technologies Ltd', 'Information Technology', 'Software - Infrastructure', 1420, 38600, 0.42, 55, 12.1, 39, 21, 13, 0.6, 1.12, 0],
  // ---- Oil, Gas & Energy ----
  ['RELIANCE', 'Reliance Industries Ltd', 'Energy', 'Oil & Gas Refining & Marketing', 1450, 1963000, 0.24, 27.6, 2.4, 50, 22, 17, 0.5, 1.05, 1],
  ['ONGC', 'Oil & Natural Gas Corporation Ltd', 'Energy', 'Oil & Gas E&P', 255, 321000, 0.28, 8.2, 0.9, 59, 8, 16, 4.6, 1.15, 1],
  ['IOC', 'Indian Oil Corporation Ltd', 'Energy', 'Oil & Gas Refining & Marketing', 145, 204000, 0.28, 9.4, 1.2, 52, 6, 21, 8.2, 1.2, 1],
  ['BPCL', 'Bharat Petroleum Corporation Ltd', 'Energy', 'Oil & Gas Refining & Marketing', 320, 139000, 0.29, 8.6, 1.6, 53, 9, 18, 5.4, 1.22, 1],
  ['GAIL', 'GAIL (India) Ltd', 'Energy', 'Oil & Gas Midstream', 195, 128000, 0.28, 10.8, 1.3, 54, 12, 20, 3.2, 1.12, 1],
  ['PETRONET', 'Petronet LNG Ltd', 'Energy', 'Oil & Gas Midstream', 305, 45600, 0.27, 12.4, 3.1, 50, 20, 16, 4.1, 1.05, 0],
  ['IGL', 'Indraprastha Gas Ltd', 'Energy', 'Oil & Gas Distribution', 220, 15400, 0.30, 13.8, 2.6, 45, 22, 14, 3.6, 0.95, 0],
  ['ATGL', 'Adani Total Gas Ltd', 'Energy', 'Oil & Gas Distribution', 720, 79200, 0.42, 89, 14.5, 38, 12, 5, 0.1, 1.18, 0],
  // ---- Automobile & Auto Components ----
  ['MARUTI', 'Maruti Suzuki India Ltd', 'Consumer Cyclical', 'Auto Manufacturers', 13500, 424000, 0.24, 26.8, 4.4, 58, 22, 13, 1.1, 1.05, 1],
  ['TATAMOTORS', 'Tata Motors Ltd', 'Consumer Cyclical', 'Auto Manufacturers', 720, 396000, 0.32, 11.4, 2.9, 43, 19, 17, 0.7, 1.28, 1],
  ['M&M', 'Mahindra & Mahindra Ltd', 'Consumer Cyclical', 'Auto Manufacturers', 3300, 410000, 0.28, 29.4, 5.2, 19, 39, 26, 0.7, 1.18, 1],
  ['BAJAJ-AUTO', 'Bajaj Auto Ltd', 'Consumer Cyclical', 'Auto Manufacturers', 8800, 246000, 0.28, 32.4, 8.9, 55, 16, 9, 1.9, 1.02, 1],
  ['EICHERMOT', 'Eicher Motors Ltd', 'Consumer Cyclical', 'Auto Manufacturers', 6100, 167000, 0.28, 33.2, 7.1, 49, 26, 12, 1.0, 1.05, 1],
  ['HEROMOTOCO', 'Hero MotoCorp Ltd', 'Consumer Cyclical', 'Auto Manufacturers', 4900, 98500, 0.29, 21.4, 5.4, 35, 32, 19, 3.1, 1.08, 1],
  ['TVSMOTOR', 'TVS Motor Company Ltd', 'Consumer Cyclical', 'Auto Manufacturers', 2900, 138000, 0.30, 58, 11.8, 58, 15, 10, 0.4, 1.12, 1],
  ['ASHOKLEY', 'Ashok Leyland Ltd', 'Consumer Cyclical', 'Auto Manufacturers', 245, 72000, 0.33, 24.6, 4.8, 52, 17, 18, 1.4, 1.32, 0],
  ['MOTHERSON', 'Samvardhana Motherson International', 'Consumer Cyclical', 'Auto Parts', 155, 108000, 0.34, 34, 4.2, 33, 25, 14, 0.4, 1.35, 1],
  ['BOSCHLTD', 'Bosch Ltd', 'Consumer Cyclical', 'Auto Parts', 36000, 106000, 0.30, 52, 12.4, 70, 8, 6, 1.3, 1.1, 0],
  ['TIINDIA', 'Tube Investments of India Ltd', 'Consumer Cyclical', 'Auto Parts', 3600, 70000, 0.31, 58, 9.8, 46, 14, 12, 0.3, 1.15, 0],
  ['EXIDEIND', 'Exide Industries Ltd', 'Consumer Cyclical', 'Auto Parts', 420, 35500, 0.36, 34, 5.2, 46, 18, 13, 0.8, 1.22, 0],
  // ---- Pharmaceuticals & Healthcare ----
  ['SUNPHARMA', 'Sun Pharmaceutical Industries Ltd', 'Healthcare', 'Drug Manufacturers', 1780, 428000, 0.23, 35, 5.9, 55, 18, 15, 0.8, 0.88, 1],
  ['DRREDDY', "Dr. Reddy's Laboratories Ltd", 'Healthcare', 'Drug Manufacturers', 1290, 108000, 0.24, 18.6, 3.6, 27, 18, 34, 1.0, 0.9, 1],
  ['CIPLA', 'Cipla Ltd', 'Healthcare', 'Drug Manufacturers', 1540, 124000, 0.24, 24.8, 4.2, 33, 26, 24, 0.9, 0.86, 1],
  ['DIVISLAB', "Divi's Laboratories Ltd", 'Healthcare', 'Drug Manufacturers', 6300, 167000, 0.26, 78, 12.6, 52, 16, 16, 0.5, 0.92, 1],
  ['TORNTPHARM', 'Torrent Pharmaceuticals Ltd', 'Healthcare', 'Drug Manufacturers', 3400, 115000, 0.25, 52, 9.4, 72, 12, 8, 0.4, 0.85, 0],
  ['ZYDUSLIFE', 'Zydus Lifesciences Ltd', 'Healthcare', 'Drug Manufacturers', 1020, 103000, 0.28, 21, 3.8, 75, 9, 8, 0.9, 0.92, 1],
  ['LUPIN', 'Lupin Ltd', 'Healthcare', 'Drug Manufacturers', 2100, 95300, 0.29, 34, 6.2, 47, 21, 18, 0.6, 0.98, 0],
  ['AUROPHARMA', 'Aurobindo Pharma Ltd', 'Healthcare', 'Drug Manufacturers', 1180, 68900, 0.31, 18.4, 2.4, 52, 17, 16, 1.1, 1.05, 0],
  ['ALKEM', 'Alkem Laboratories Ltd', 'Healthcare', 'Drug Manufacturers', 5400, 64400, 0.27, 36, 6.1, 71, 11, 8, 0.7, 0.85, 0],
  ['MANKIND', 'Mankind Pharma Ltd', 'Healthcare', 'Drug Manufacturers', 2350, 92000, 0.28, 42, 7.8, 75, 10, 6, 0.4, 0.88, 0],
  ['APOLLOHOSP', 'Apollo Hospitals Enterprise Ltd', 'Healthcare', 'Medical Care Facilities', 7200, 104000, 0.28, 74, 12.6, 30, 45, 14, 0.2, 1.02, 1],
  ['MAXHEALTH', 'Max Healthcare Institute Ltd', 'Healthcare', 'Medical Care Facilities', 1120, 108000, 0.29, 68, 9.4, 24, 42, 22, 0.3, 0.95, 0],
  ['POLYMED', 'Poly Medicure Ltd', 'Healthcare', 'Medical Instruments', 2350, 22500, 0.33, 64, 12.4, 74, 12, 7, 0.3, 0.92, 0],
  // ---- FMCG ----
  ['HINDUNILVR', 'Hindustan Unilever Ltd', 'Consumer Defensive', 'Household & Personal Products', 2450, 574000, 0.18, 52, 10.8, 62, 13, 14, 1.8, 0.72, 1],
  ['ITC', 'ITC Ltd', 'Consumer Defensive', 'Tobacco', 425, 533000, 0.19, 27.4, 7.9, 0, 43, 41, 3.2, 0.82, 1],
  ['NESTLEIND', 'Nestle India Ltd', 'Consumer Defensive', 'Packaged Foods', 2280, 220000, 0.18, 66, 58, 63, 11, 10, 1.4, 0.68, 1],
  ['BRITANNIA', 'Britannia Industries Ltd', 'Consumer Defensive', 'Packaged Foods', 5400, 130000, 0.20, 54, 21.4, 0, 19, 26, 1.5, 0.72, 1],
  ['DABUR', 'Dabur India Ltd', 'Consumer Defensive', 'Household & Personal Products', 520, 92200, 0.21, 46, 8.6, 67, 12, 11, 1.4, 0.75, 1],
  ['GODREJCP', 'Godrej Consumer Products Ltd', 'Consumer Defensive', 'Household & Personal Products', 1180, 120000, 0.22, 48, 8.9, 64, 15, 12, 1.6, 0.78, 1],
  ['MARICO', 'Marico Ltd', 'Consumer Defensive', 'Household & Personal Products', 680, 88100, 0.21, 52, 11.6, 60, 24, 9, 1.7, 0.72, 1],
  ['TATACONSUM', 'Tata Consumer Products Ltd', 'Consumer Defensive', 'Packaged Foods', 1100, 109000, 0.22, 72, 4.8, 34, 24, 26, 0.8, 0.8, 1],
  ['VBL', 'Varun Beverages Ltd', 'Consumer Defensive', 'Beverages', 520, 173000, 0.27, 62, 12.4, 93, 5, 2, 0.3, 1.02, 1],
  ['COLPAL', 'Colgate-Palmolive (India) Ltd', 'Consumer Defensive', 'Household & Personal Products', 2450, 66500, 0.20, 46, 28.6, 0, 25, 15, 2.2, 0.65, 0],
  ['PATANJALI', 'Patanjali Foods Ltd', 'Consumer Defensive', 'Packaged Foods', 1750, 63500, 0.32, 42, 5.4, 74, 6, 5, 1.2, 0.95, 0],
  // ---- Metals & Mining ----
  ['TATASTEEL', 'Tata Steel Ltd', 'Materials', 'Steel', 175, 219000, 0.30, 42, 2.1, 33, 20, 25, 2.5, 1.38, 1],
  ['JSWSTEEL', 'JSW Steel Ltd', 'Materials', 'Steel', 1020, 249000, 0.28, 58, 3.4, 45, 22, 17, 0.8, 1.32, 1],
  ['HINDALCO', 'Hindalco Industries Ltd', 'Materials', 'Aluminium', 680, 153000, 0.30, 11.2, 1.4, 35, 26, 24, 0.6, 1.35, 1],
  ['JINDALSTEL', 'Jindal Steel & Power Ltd', 'Materials', 'Steel', 1050, 107000, 0.31, 26, 2.6, 61, 15, 12, 0.7, 1.4, 1],
  ['SAIL', 'Steel Authority of India Ltd', 'Materials', 'Steel', 135, 55700, 0.34, 38, 1.7, 65, 8, 16, 1.2, 1.45, 0],
  ['NMDC', 'NMDC Ltd', 'Materials', 'Other Industrial Metals & Mining', 72, 62900, 0.32, 10.4, 1.7, 60, 10, 19, 1.8, 1.35, 0],
  ['VEDL', 'Vedanta Ltd', 'Materials', 'Other Industrial Metals & Mining', 480, 187000, 0.34, 14, 4.2, 56, 10, 15, 6.2, 1.42, 1],
  ['NATIONALUM', 'National Aluminium Company Ltd', 'Materials', 'Aluminium', 190, 34800, 0.35, 9.6, 1.9, 52, 11, 21, 4.8, 1.38, 0],
  ['HINDZINC', 'Hindustan Zinc Ltd', 'Materials', 'Other Industrial Metals & Mining', 460, 194000, 0.33, 21, 6.2, 64, 12, 13, 6.8, 1.2, 0],
  // ---- Construction & Cement ----
  ['LT', 'Larsen & Toubro Ltd', 'Industrials', 'Engineering & Construction', 3650, 502000, 0.25, 34, 5.4, 0, 25, 38, 0.9, 1.18, 1],
  ['ULTRACEMCO', 'UltraTech Cement Ltd', 'Materials', 'Building Materials', 11800, 340000, 0.23, 48, 5.2, 60, 17, 12, 0.7, 1.05, 1],
  ['GRASIM', 'Grasim Industries Ltd', 'Materials', 'Building Materials', 2680, 181000, 0.24, 32, 1.9, 43, 15, 16, 0.6, 1.1, 1],
  ['SHREECEM', 'Shree Cement Ltd', 'Materials', 'Building Materials', 29500, 106000, 0.25, 48, 4.6, 63, 9, 11, 0.7, 1.05, 1],
  ['AMBUJACEM', 'Ambuja Cements Ltd', 'Materials', 'Building Materials', 590, 145000, 0.26, 52, 3.2, 71, 8, 5, 0.5, 1.12, 1],
  ['ACC', 'ACC Ltd', 'Materials', 'Building Materials', 1950, 36700, 0.27, 55, 3.1, 71, 8, 6, 0.6, 1.12, 0],
  ['DALBHARAT', 'Dalmia Bharat Ltd', 'Materials', 'Building Materials', 1950, 36300, 0.28, 52, 3.6, 56, 10, 12, 0.6, 1.1, 0],
  ['JKCEMENT', 'JK Cement Ltd', 'Materials', 'Building Materials', 4400, 34000, 0.29, 45, 4.1, 66, 10, 9, 0.6, 1.1, 0],
  ['ADANIENT', 'Adani Enterprises Ltd', 'Industrials', 'Conglomerates', 2450, 280000, 0.42, 72, 6.8, 73, 15, 5, 0.1, 1.5, 1],
  ['ADANIPORTS', 'Adani Ports & SEZ Ltd', 'Industrials', 'Marine Ports & Logistics', 1420, 307000, 0.38, 32, 5.1, 66, 17, 10, 0.5, 1.32, 1],
  ['GMRAIRPORT', 'GMR Airports Ltd', 'Industrials', 'Airport Operators', 85, 88000, 0.40, 62, 4.2, 64, 11, 8, 0, 1.28, 0],
  ['NCC', 'NCC Ltd', 'Industrials', 'Engineering & Construction', 235, 14800, 0.42, 24, 2.4, 22, 20, 26, 0.4, 1.35, 0],
  ['IRB', 'IRB Infrastructure Developers Ltd', 'Industrials', 'Infrastructure Operations', 52, 31200, 0.40, 42, 3.1, 63, 22, 8, 0.6, 1.25, 0],
  // ---- Power & Utilities ----
  ['NTPC', 'NTPC Ltd', 'Utilities', 'Utilities - Regulated Electric', 350, 340000, 0.25, 15.4, 2.0, 51, 16, 25, 2.4, 1.05, 1],
  ['POWERGRID', 'Power Grid Corporation of India Ltd', 'Utilities', 'Utilities - Regulated Electric', 290, 270000, 0.22, 17.2, 2.8, 51, 28, 16, 3.6, 0.92, 1],
  ['TATAPOWER', 'Tata Power Company Ltd', 'Utilities', 'Utilities - Diversified', 390, 124000, 0.30, 34, 3.9, 46, 18, 20, 0.6, 1.15, 1],
  ['ADANIPOWER', 'Adani Power Ltd', 'Utilities', 'Utilities - Independent Power Producers', 590, 228000, 0.42, 16, 3.1, 75, 10, 6, 0.1, 1.45, 0],
  ['JSWENERGY', 'JSW Energy Ltd', 'Utilities', 'Utilities - Independent Power Producers', 560, 97000, 0.36, 42, 3.6, 69, 11, 8, 0.3, 1.2, 0],
  ['NHPC', 'NHPC Ltd', 'Utilities', 'Utilities - Regulated Electric', 88, 88000, 0.30, 32, 2.6, 71, 5, 14, 1.8, 1.1, 0],
  ['SJVN', 'SJVN Ltd', 'Utilities', 'Utilities - Regulated Electric', 105, 41000, 0.34, 38, 2.4, 90, 2, 4, 1.6, 1.15, 0],
  ['TORNTPOWER', 'Torrent Power Ltd', 'Utilities', 'Utilities - Regulated Electric', 1350, 65000, 0.29, 34, 4.6, 72, 11, 9, 0.8, 0.95, 0],
  ['SUZLON', 'Suzlon Energy Ltd', 'Industrials', 'Solar & Wind Energy', 62, 84000, 0.52, 68, 18.2, 13, 21, 12, 0, 1.55, 0],
  ['INOXWIND', 'Inox Wind Ltd', 'Industrials', 'Solar & Wind Energy', 185, 24200, 0.55, 85, 12.4, 74, 8, 5, 0, 1.6, 0],
  // ---- Telecom & Communication ----
  ['BHARTIARTL', 'Bharti Airtel Ltd', 'Communication Services', 'Telecom Services', 1950, 1162000, 0.23, 46, 9.4, 54, 25, 15, 0.6, 0.88, 1],
  ['INDUSTOWER', 'Indus Towers Ltd', 'Communication Services', 'Telecom Services', 355, 95000, 0.32, 12.6, 4.8, 69, 21, 7, 2.1, 1.25, 1],
  ['IDEA', 'Vodafone Idea Ltd', 'Communication Services', 'Telecom Services', 9.5, 67000, 0.62, 0, 0.4, 74, 2, 3, 0, 1.8, 0],
  ['TATACOMM', 'Tata Communications Ltd', 'Communication Services', 'Telecom Services', 1650, 47000, 0.31, 42, 12.4, 74, 11, 6, 0.5, 1.05, 0],
  // ---- Consumer Discretionary / Retail ----
  ['TITAN', 'Titan Company Ltd', 'Consumer Cyclical', 'Luxury Goods', 3550, 315000, 0.26, 82, 26.4, 53, 18, 13, 0.4, 0.95, 1],
  ['TRENT', 'Trent Ltd', 'Consumer Cyclical', 'Apparel Retail', 5300, 189000, 0.32, 105, 32.6, 37, 24, 14, 0.2, 1.05, 1],
  ['DMART', 'Avenue Supermarts Ltd', 'Consumer Defensive', 'Grocery Stores', 4100, 267000, 0.27, 96, 13.2, 75, 9, 6, 0, 0.88, 1],
  ['ZOMATO', 'Eternal Ltd (Zomato)', 'Consumer Cyclical', 'Internet Retail & Food Delivery', 295, 285000, 0.42, 92, 8.4, 0, 24, 18, 0, 1.35, 1],
  ['NYKAA', 'FSN E-Commerce Ventures (Nykaa)', 'Consumer Cyclical', 'Internet Retail', 220, 63000, 0.44, 125, 14.6, 52, 15, 10, 0, 1.25, 0],
  ['JUBLFOOD', 'Jubilant FoodWorks Ltd', 'Consumer Cyclical', 'Restaurants', 685, 45000, 0.32, 98, 14.2, 41, 26, 16, 0.2, 1.05, 0],
  ['DEVYANI', 'Devyani International Ltd', 'Consumer Cyclical', 'Restaurants', 172, 20300, 0.36, 74, 9.8, 58, 22, 11, 0.1, 1.1, 0],
  ['POLICYBZR', 'PB Fintech Ltd (Policybazaar)', 'Financial Services', 'Insurance - Marketplace', 1720, 79000, 0.44, 108, 11.2, 51, 22, 12, 0, 1.3, 0],
  ['PAYTM', 'One97 Communications (Paytm)', 'Financial Services', 'Software - Platform', 810, 51500, 0.5, 0, 5.4, 0, 20, 15, 0, 1.45, 0],
  // ---- Consumer Durables / Electronics ----
  ['ASIANPAINT', 'Asian Paints Ltd', 'Materials', 'Specialty Chemicals', 2350, 225000, 0.22, 55, 13.4, 53, 17, 13, 1.3, 0.85, 1],
  ['PIDILITIND', 'Pidilite Industries Ltd', 'Materials', 'Specialty Chemicals', 3000, 152000, 0.21, 72, 15.8, 70, 11, 8, 0.5, 0.78, 1],
  ['PGHH', 'Procter & Gamble Health & Hygiene', 'Consumer Defensive', 'Household & Personal Products', 15800, 50800, 0.22, 68, 22.4, 0, 25, 12, 2.4, 0.7, 0],
  ['HAVELLS', 'Havells India Ltd', 'Consumer Cyclical', 'Furnishings, Fixtures & Appliances', 1560, 98000, 0.27, 62, 10.8, 62, 18, 11, 0.9, 1.02, 1],
  ['VOLTAS', 'Voltas Ltd', 'Consumer Cyclical', 'Furnishings, Fixtures & Appliances', 1450, 48000, 0.30, 62, 8.9, 31, 24, 22, 0.5, 1.08, 1],
  ['CROMPTON', 'Crompton Greaves Consumer Electricals', 'Consumer Cyclical', 'Furnishings, Fixtures & Appliances', 355, 22700, 0.31, 58, 8.2, 0, 24, 21, 0.7, 1.1, 0],
  ['DIXON', 'Dixon Technologies (India) Ltd', 'Consumer Cyclical', 'Electronic Components', 16500, 99000, 0.40, 118, 32.4, 33, 22, 13, 0.1, 1.35, 1],
  ['POLYCAB', 'Polycab India Ltd', 'Consumer Cyclical', 'Electronic Components', 6800, 102000, 0.32, 45, 9.2, 62, 14, 11, 0.6, 1.15, 1],
  ['SYMPHONY', 'Symphony Ltd', 'Consumer Cyclical', 'Furnishings, Fixtures & Appliances', 1150, 7900, 0.33, 58, 10.4, 74, 9, 5, 0.9, 0.98, 0],
  ['WHIRLPOOL', 'Whirlpool of India Ltd', 'Consumer Cyclical', 'Furnishings, Fixtures & Appliances', 1150, 14500, 0.34, 52, 6.8, 51, 17, 12, 0.4, 1.05, 0],
  // ---- Realty ----
  ['DLF', 'DLF Ltd', 'Real Estate', 'Real Estate - Diversified', 780, 614000, 0.32, 68, 4.6, 74, 17, 6, 0.7, 1.28, 1],
  ['GODREJPROP', 'Godrej Properties Ltd', 'Real Estate', 'Real Estate - Development', 2150, 64000, 0.34, 82, 5.8, 60, 22, 11, 0.2, 1.32, 1],
  ['OBEROIRLTY', 'Oberoi Realty Ltd', 'Real Estate', 'Real Estate - Development', 1780, 64800, 0.33, 45, 5.2, 68, 18, 8, 0.4, 1.25, 1],
  ['PRESTIGE', 'Prestige Estates Projects Ltd', 'Real Estate', 'Real Estate - Development', 1450, 70000, 0.36, 58, 4.4, 65, 18, 10, 0.2, 1.35, 0],
  ['LODHA', 'Macrotech Developers Ltd', 'Real Estate', 'Real Estate - Development', 1250, 124000, 0.35, 62, 5.4, 72, 14, 8, 0.2, 1.3, 1],
  ['PHOENIXLTD', 'The Phoenix Mills Ltd', 'Real Estate', 'Real Estate - Development', 1650, 59200, 0.32, 42, 5.1, 62, 22, 12, 0.3, 1.2, 0],
  // ---- Chemicals ----
  ['SRF', 'SRF Ltd', 'Materials', 'Specialty Chemicals', 2850, 84000, 0.28, 48, 5.8, 51, 18, 15, 0.5, 1.1, 1],
  ['PIIND', 'PI Industries Ltd', 'Materials', 'Agricultural Inputs', 3800, 57500, 0.29, 34, 6.4, 53, 20, 14, 0.6, 1.02, 0],
  ['UPL', 'UPL Ltd', 'Materials', 'Agricultural Inputs', 680, 51000, 0.31, 18, 2.6, 33, 24, 22, 0.9, 1.15, 0],
  ['DEEPAKNTR', 'Deepak Nitrite Ltd', 'Materials', 'Specialty Chemicals', 2450, 33400, 0.34, 52, 6.8, 49, 17, 14, 0.3, 1.18, 0],
  ['AARTIIND', 'Aarti Industries Ltd', 'Materials', 'Specialty Chemicals', 440, 16000, 0.36, 42, 3.6, 51, 18, 14, 0.6, 1.22, 0],
  ['TATACHEM', 'Tata Chemicals Ltd', 'Materials', 'Specialty Chemicals', 1050, 26700, 0.30, 38, 2.4, 38, 18, 21, 1.2, 1.05, 0],
  ['ATUL', 'Atul Ltd', 'Materials', 'Specialty Chemicals', 7300, 21500, 0.28, 46, 4.6, 44, 15, 16, 0.6, 1.0, 0],
  ['NAVINFLUOR', 'Navin Fluorine International Ltd', 'Materials', 'Specialty Chemicals', 3450, 17100, 0.33, 62, 9.4, 38, 24, 15, 0.3, 1.08, 0],
  // ---- Aerospace & Defence ----
  ['HAL', 'Hindustan Aeronautics Ltd', 'Industrials', 'Aerospace & Defense', 4400, 294000, 0.38, 38, 9.8, 72, 13, 11, 0.9, 1.18, 1],
  ['BEL', 'Bharat Electronics Ltd', 'Industrials', 'Aerospace & Defense', 390, 285000, 0.36, 52, 14.2, 52, 17, 20, 0.7, 1.22, 1],
  ['BDL', 'Bharat Dynamics Ltd', 'Industrials', 'Aerospace & Defense', 1250, 46000, 0.44, 78, 12.4, 75, 3, 8, 0.4, 1.3, 0],
  ['MAZDOCK', 'Mazagon Dock Shipbuilders Ltd', 'Industrials', 'Aerospace & Defense', 2600, 105000, 0.48, 52, 9.6, 74, 4, 9, 0.6, 1.35, 1],
  ['COCHINSHIP', 'Cochin Shipyard Ltd', 'Industrials', 'Aerospace & Defense', 1600, 42000, 0.5, 48, 7.4, 73, 5, 9, 0.7, 1.38, 0],
  ['DATAPATTNS', 'Data Patterns (India) Ltd', 'Industrials', 'Aerospace & Defense', 2350, 13200, 0.46, 58, 8.2, 52, 15, 11, 0.3, 1.32, 0],
  ['PARAS', 'Paras Defence & Space Technologies', 'Industrials', 'Aerospace & Defense', 1150, 4600, 0.52, 85, 9.8, 65, 8, 7, 0.2, 1.4, 0],
  // ---- Transportation & Logistics ----
  ['INDIGO', 'InterGlobe Aviation Ltd', 'Industrials', 'Airlines', 5600, 217000, 0.32, 22, 12.4, 64, 24, 8, 0, 1.28, 1],
  ['IRCTC', 'Indian Railway Catering & Tourism Corp', 'Industrials', 'Travel Services', 780, 62400, 0.34, 44, 14.6, 63, 8, 12, 0.9, 1.15, 0],
  ['CONCOR', 'Container Corporation of India Ltd', 'Industrials', 'Marine Ports & Logistics', 820, 50000, 0.32, 32, 4.6, 55, 22, 16, 1.2, 1.15, 0],
  ['DELHIVERY', 'Delhivery Ltd', 'Industrials', 'Integrated Freight & Logistics', 350, 26000, 0.44, 0, 5.8, 0, 32, 20, 0, 1.3, 0],
  ['BLUEDART', 'Blue Dart Express Ltd', 'Industrials', 'Integrated Freight & Logistics', 6400, 15200, 0.31, 38, 9.2, 0, 12, 24, 0.8, 1.05, 0],
  ['RVNL', 'Rail Vikas Nigam Ltd', 'Industrials', 'Engineering & Construction', 380, 79000, 0.46, 52, 6.4, 72, 5, 10, 0.8, 1.42, 0],
  // ---- Media & Entertainment ----
  ['PVRINOX', 'PVR INOX Ltd', 'Communication Services', 'Entertainment', 1050, 10300, 0.36, 0, 3.4, 0, 24, 22, 0, 1.25, 0],
  ['SUNTV', 'Sun TV Network Ltd', 'Communication Services', 'Entertainment', 580, 23000, 0.32, 14, 3.2, 75, 10, 6, 2.2, 1.05, 0],
  ['ZEEL', 'Zee Entertainment Enterprises Ltd', 'Communication Services', 'Entertainment', 110, 10600, 0.42, 24, 1.6, 4, 42, 28, 0, 1.3, 0],
  ['NAZARA', 'Nazara Technologies Ltd', 'Communication Services', 'Electronic Gaming & Multimedia', 980, 7500, 0.52, 62, 5.4, 34, 22, 12, 0, 1.45, 0],
  // ---- Textiles & Paper ----
  ['TITAGARH', 'Titagarh Rail Systems Ltd', 'Industrials', 'Railroads', 1050, 30000, 0.48, 45, 8.6, 45, 15, 12, 0.3, 1.4, 0],
  ['TRIDENT', 'Trident Ltd', 'Consumer Cyclical', 'Textile Manufacturing', 32, 16400, 0.42, 38, 2.8, 73, 8, 8, 0.8, 1.32, 0],
  ['PAGEIND', 'Page Industries Ltd', 'Consumer Cyclical', 'Apparel Manufacturing', 42000, 46500, 0.28, 58, 28.4, 0, 21, 16, 1.1, 0.85, 0],
  ['JKPAPER', 'JK Paper Ltd', 'Materials', 'Paper & Paper Products', 380, 6700, 0.34, 12, 1.6, 47, 15, 16, 1.8, 1.1, 0],
  // ---- Agri & Food Processing ----
  ['KRBL', 'KRBL Ltd', 'Consumer Defensive', 'Packaged Foods', 320, 7600, 0.36, 16, 1.8, 51, 14, 15, 1.4, 1.15, 0],
  ['LTFOODS', 'LT Foods Ltd', 'Consumer Defensive', 'Packaged Foods', 350, 12000, 0.36, 26, 3.4, 51, 14, 13, 0.9, 1.2, 0],
  ['GBFOODS', 'G B Foods Ltd', 'Consumer Defensive', 'Packaged Foods', 720, 8500, 0.38, 48, 6.2, 68, 8, 9, 0.5, 1.15, 0],
]

/** US mega-caps (USD) */
const US_ROWS: Row[] = [
  ['AAPL', 'Apple Inc', 'Technology', 'Consumer Electronics', 255, 3830000, 0.24, 35, 52, 0, 62, 8, 0.5, 1.1, 1],
  ['MSFT', 'Microsoft Corporation', 'Technology', 'Software - Infrastructure', 495, 3690000, 0.23, 34, 12, 0, 60, 9, 0.7, 1.05, 1],
  ['GOOGL', 'Alphabet Inc', 'Technology', 'Internet Content & Information', 205, 2500000, 0.27, 24, 7, 0, 42, 10, 0.4, 1.12, 1],
  ['AMZN', 'Amazon.com Inc', 'Consumer Cyclical', 'Internet Retail', 235, 2500000, 0.28, 38, 7.6, 0, 38, 12, 0, 1.2, 1],
  ['NVDA', 'NVIDIA Corporation', 'Technology', 'Semiconductors', 185, 4500000, 0.48, 48, 32, 0, 65, 7, 0.1, 1.6, 1],
  ['META', 'Meta Platforms Inc', 'Technology', 'Internet Content & Information', 640, 1600000, 0.34, 26, 8.4, 0, 58, 11, 0.4, 1.25, 1],
  ['TSLA', 'Tesla Inc', 'Consumer Cyclical', 'Auto Manufacturers', 430, 1400000, 0.55, 92, 14.6, 13, 43, 8, 0, 1.7, 1],
  ['AMD', 'Advanced Micro Devices Inc', 'Technology', 'Semiconductors', 195, 317000, 0.48, 46, 4.2, 0, 48, 14, 0, 1.55, 1],
  ['NFLX', 'Netflix Inc', 'Communication Services', 'Entertainment', 1080, 461000, 0.35, 42, 12.4, 0, 45, 15, 0, 1.25, 1],
  ['JPM', 'JPMorgan Chase & Co', 'Financial Services', 'Banks', 310, 870000, 0.23, 14, 2.3, 0, 35, 20, 2.1, 1.05, 1],
]

function build(rows: Row[], exchange: 'NSE' | 'NASDAQ' | 'NYSE', suffix: string, currency: 'INR' | 'USD'): CompanyInfo[] {
  return rows.map(r => ({
    symbol: r[0] + suffix,
    name: r[1],
    sector: r[2],
    industry: r[3],
    basePrice: r[4],
    mcapCr: r[5],
    vol: r[6],
    pe: r[7],
    pb: r[8],
    promoterPct: r[9],
    fiiPct: r[10],
    diiPct: r[11],
    divYield: r[12],
    beta: r[13],
    isNifty50: r[14] === 1,
    mcapClass: classify(r[5]),
    exchange,
    currency,
  }))
}

export const NSE_COMPANIES: CompanyInfo[] = build(NSE_ROWS, 'NSE', '.NS', 'INR')
export const US_COMPANIES: CompanyInfo[] = build(US_ROWS, 'NASDAQ', '', 'USD')
export const ALL_COMPANIES: CompanyInfo[] = [...NSE_COMPANIES, ...US_COMPANIES]

export const COMPANY_MAP: Map<string, CompanyInfo> = new Map(ALL_COMPANIES.map(c => [c.symbol, c]))

// ---------------------------------------------------------------------------
// Indices — value = anchor level; constituents weighted by mcap
// ---------------------------------------------------------------------------

export interface IndexInfo {
  symbol: string
  name: string
  shortName: string
  kind: 'NSE' | 'BSE' | 'GLOBAL' | 'SECTOR'
  base: number
  vol: number
  constituents?: string[]
  country?: string
}

export const INDEX_LIST: IndexInfo[] = [
  { symbol: '^NSEI', name: 'NIFTY 50', shortName: 'NIFTY 50', kind: 'NSE', base: 26250, vol: 0.13, constituents: NSE_COMPANIES.filter(c => c.isNifty50).map(c => c.symbol) },
  { symbol: '^BSESN', name: 'BSE SENSEX', shortName: 'SENSEX', kind: 'BSE', base: 85800, vol: 0.13 },
  { symbol: '^NSEBANK', name: 'NIFTY BANK', shortName: 'BANK NIFTY', kind: 'NSE', base: 59200, vol: 0.16 },
  { symbol: '^NSMIDCP', name: 'NIFTY NEXT 50', shortName: 'NEXT 50', kind: 'NSE', base: 68500, vol: 0.17 },
  { symbol: '^CNXIT', name: 'NIFTY IT', shortName: 'NIFTY IT', kind: 'SECTOR', base: 41200, vol: 0.19 },
  { symbol: '^CNXAUTO', name: 'NIFTY AUTO', shortName: 'NIFTY AUTO', kind: 'SECTOR', base: 26800, vol: 0.2 },
  { symbol: '^CNXPHARMA', name: 'NIFTY PHARMA', shortName: 'NIFTY PHARMA', kind: 'SECTOR', base: 21900, vol: 0.17 },
  { symbol: '^CNXFMCG', name: 'NIFTY FMCG', shortName: 'NIFTY FMCG', kind: 'SECTOR', base: 57800, vol: 0.13 },
  { symbol: '^CNXMETAL', name: 'NIFTY METAL', shortName: 'NIFTY METAL', kind: 'SECTOR', base: 9800, vol: 0.24 },
  { symbol: '^CNXENERGY', name: 'NIFTY ENERGY', shortName: 'NIFTY ENERGY', kind: 'SECTOR', base: 42800, vol: 0.2 },
  { symbol: '^CNXPSUBANK', name: 'NIFTY PSU BANK', shortName: 'PSU BANK', kind: 'SECTOR', base: 7450, vol: 0.26 },
  { symbol: '^CNXINFRA', name: 'NIFTY INFRA', shortName: 'NIFTY INFRA', kind: 'SECTOR', base: 9200, vol: 0.18 },
  { symbol: '^CNXREALTY', name: 'NIFTY REALTY', shortName: 'NIFTY REALTY', kind: 'SECTOR', base: 1050, vol: 0.27 },
  { symbol: '^CNXDEFENCE', name: 'NIFTY DEFENCE', shortName: 'NIFTY DEFENCE', kind: 'SECTOR', base: 7200, vol: 0.3 },
  { symbol: '^INDIAVIX', name: 'INDIA VIX', shortName: 'INDIA VIX', kind: 'NSE', base: 12.8, vol: 0.85 },
  // Global
  { symbol: '^GSPC', name: 'S&P 500', shortName: 'S&P 500', kind: 'GLOBAL', base: 6450, vol: 0.14, country: 'USA' },
  { symbol: '^IXIC', name: 'NASDAQ Composite', shortName: 'NASDAQ', kind: 'GLOBAL', base: 21800, vol: 0.18, country: 'USA' },
  { symbol: '^DJI', name: 'Dow Jones Industrial Average', shortName: 'DOW JONES', kind: 'GLOBAL', base: 47800, vol: 0.13, country: 'USA' },
  { symbol: '^FTSE', name: 'FTSE 100', shortName: 'FTSE 100', kind: 'GLOBAL', base: 8900, vol: 0.12, country: 'UK' },
  { symbol: '^GDAXI', name: 'DAX', shortName: 'DAX', kind: 'GLOBAL', base: 23400, vol: 0.15, country: 'Germany' },
  { symbol: '^N225', name: 'Nikkei 225', shortName: 'NIKKEI 225', kind: 'GLOBAL', base: 51200, vol: 0.17, country: 'Japan' },
  { symbol: '^HSI', name: 'Hang Seng Index', shortName: 'HANG SENG', kind: 'GLOBAL', base: 26800, vol: 0.2, country: 'Hong Kong' },
  { symbol: '^SSEC', name: 'Shanghai Composite', shortName: 'SHANGHAI', kind: 'GLOBAL', base: 3850, vol: 0.16, country: 'China' },
]

export const INDEX_MAP: Map<string, IndexInfo> = new Map(INDEX_LIST.map(i => [i.symbol, i]))

// ---------------------------------------------------------------------------
// ETFs
// ---------------------------------------------------------------------------

export interface EtfInfo {
  symbol: string
  name: string
  category: string
  base: number
  expenseRatio: number
  tracks: string
  aumCr: number
  vol: number
}

export const ETF_LIST: EtfInfo[] = [
  { symbol: 'NIFTYBEES.NS', name: 'Nippon India ETF Nifty 50 BeES', category: 'Equity - Index', base: 292, expenseRatio: 0.05, tracks: 'NIFTY 50', aumCr: 42500, vol: 0.13 },
  { symbol: 'BANKBEES.NS', name: 'Nippon India ETF Bank BeES', category: 'Equity - Sector', base: 508, expenseRatio: 0.08, tracks: 'NIFTY BANK', aumCr: 6800, vol: 0.16 },
  { symbol: 'JUNIORBEES.NS', name: 'Nippon India ETF Nifty Next 50 BeES', category: 'Equity - Index', base: 782, expenseRatio: 0.12, tracks: 'NIFTY NEXT 50', aumCr: 8200, vol: 0.17 },
  { symbol: 'GOLDBEES.NS', name: 'Nippon India ETF Gold BeES', category: 'Commodity - Gold', base: 88, expenseRatio: 0.51, tracks: 'Domestic Gold Price', aumCr: 28400, vol: 0.14 },
  { symbol: 'SILVERBEES.NS', name: 'Nippon India Silver ETF', category: 'Commodity - Silver', base: 108, expenseRatio: 0.51, tracks: 'Domestic Silver Price', aumCr: 2900, vol: 0.22 },
  { symbol: 'LIQUIDBEES.NS', name: 'Nippon India ETF Liquid BeES', category: 'Debt - Liquid', base: 1000, expenseRatio: 0.08, tracks: 'Overnight Rates', aumCr: 32000, vol: 0.01 },
  { symbol: 'CPSEETF.NS', name: 'CPSE ETF', category: 'Equity - Thematic', base: 128, expenseRatio: 0.06, tracks: 'CPSE Index', aumCr: 5400, vol: 0.24 },
  { symbol: 'MID150BEES.NS', name: 'Nippon India Nifty Midcap 150 ETF', category: 'Equity - Index', base: 232, expenseRatio: 0.14, tracks: 'NIFTY MIDCAP 150', aumCr: 3100, vol: 0.2 },
]

export const ETF_MAP: Map<string, EtfInfo> = new Map(ETF_LIST.map(e => [e.symbol, e]))

// ---------------------------------------------------------------------------
// Sectors (for sector pages / heatmap)
// ---------------------------------------------------------------------------

export const INDEX_SYMBOLS: string[] = INDEX_LIST.map(i => i.symbol)

export const SECTORS: Array<{ name: string; icon: string }> = [
  { name: 'Financial Services', icon: 'landmark' },
  { name: 'Information Technology', icon: 'cpu' },
  { name: 'Energy', icon: 'flame' },
  { name: 'Consumer Cyclical', icon: 'car' },
  { name: 'Healthcare', icon: 'pill' },
  { name: 'Consumer Defensive', icon: 'shopping-basket' },
  { name: 'Materials', icon: 'gem' },
  { name: 'Industrials', icon: 'factory' },
  { name: 'Utilities', icon: 'plug' },
  { name: 'Communication Services', icon: 'radio' },
  { name: 'Real Estate', icon: 'building' },
]

export function companiesInSector(sector: string): CompanyInfo[] {
  return NSE_COMPANIES.filter(c => c.sector === sector)
}

export const NSE_SYMBOLS: string[] = NSE_COMPANIES.map(c => c.symbol)
export const US_SYMBOLS_LIST: string[] = US_COMPANIES.map(c => c.symbol)
export const NIFTY50_SYMBOLS: string[] = NSE_COMPANIES.filter(c => c.isNifty50).map(c => c.symbol)
