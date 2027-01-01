import type { Metadata, Viewport } from 'next'
import { DM_Sans, JetBrains_Mono, Sora } from 'next/font/google'
import './globals.css'
import { Providers } from '@/components/providers'

const sans = DM_Sans({ subsets: ['latin'], variable: '--font-sans-base', display: 'swap' })
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono-num', display: 'swap' })
const sora = Sora({ subsets: ['latin'], variable: '--font-display', display: 'swap' })

export const metadata: Metadata = {
  title: 'TradeSim Pro — India\'s most realistic paper trading platform',
  description:
    'Trade 150+ NSE, BSE & US stocks with live market data, real charts and ₹10,00,000 virtual money. Real data, virtual money, real emotions — zero risk.',
  applicationName: 'TradeSim Pro',
  keywords: ['paper trading', 'stock market simulator', 'NSE', 'BSE', 'virtual trading', 'Indian stock market'],
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0a0f1c' },
    { media: '(prefers-color-scheme: light)', color: '#f5f7fa' },
  ],
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${sans.variable} ${mono.variable} ${sora.variable}`}>
      <body className="min-h-screen bg-background font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
