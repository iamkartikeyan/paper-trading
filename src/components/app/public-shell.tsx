'use client'

import { navigate } from '@/lib/hash-router'
import { ThemeToggle } from './theme-toggle'
import { BrandMark, BrandText } from './brand-logo'
import { IMAGES } from '@/lib/images'
import { cn } from '@/lib/utils'
import { Menu, X } from 'lucide-react'
import { useState } from 'react'

const LINKS = [
  { label: 'Features', to: '/features' },
  { label: 'Pricing', to: '/pricing' },
  { label: 'Markets', to: '/markets' },
  { label: 'About', to: '/about' },
  { label: 'Learn', to: '/learn' },
  { label: 'Help', to: '/help' },
]

export function PublicShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="app-bg flex min-h-screen flex-col text-foreground">
      {/* ---------- Navbar ---------- */}
      <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 md:px-6">
          <button onClick={() => navigate('/')} className="flex items-center gap-2.5" aria-label="TradeSim Pro home">
            <BrandMark size={36} className="drop-shadow-md" />
            <BrandText className="text-lg" />
          </button>
          <nav className="ml-6 hidden items-center gap-1 lg:flex" aria-label="main">
            {LINKS.map(l => (
              <button
                key={l.to}
                onClick={() => navigate(l.to)}
                className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {l.label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2.5">
            <div className="hidden sm:block">
              <ThemeToggle />
            </div>
            <button
              onClick={() => navigate('/login')}
              className="hidden h-9 rounded-xl px-4 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:block"
            >
              Log in
            </button>
            <button
              onClick={() => navigate('/signup')}
              className="gradient-primary h-9 rounded-xl px-4 text-sm font-semibold text-white shadow-lg shadow-emerald-900/25 transition-transform hover:scale-[1.03] active:scale-[0.97]"
            >
              Start free
            </button>
            <button className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground lg:hidden" onClick={() => setOpen(v => !v)} aria-label="Menu">
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {open && (
          <nav className="border-t border-border bg-background px-4 py-3 lg:hidden" aria-label="mobile">
            {LINKS.map(l => (
              <button key={l.to} onClick={() => { navigate(l.to); setOpen(false) }} className="block w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
                {l.label}
              </button>
            ))}
          </nav>
        )}
      </header>

      {/* ---------- Content ---------- */}
      <main className="flex-1">{children}</main>

      {/* ---------- Footer ---------- */}
      <footer className="mt-auto border-t border-border bg-card">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 pb-24 md:grid-cols-5 md:px-6 md:pb-12">
          <div className="md:col-span-2">
            <div className="flex items-center gap-2.5">
              <BrandMark size={36} className="drop-shadow-md" />
              <BrandText className="text-lg" />
            </div>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
              India&apos;s most realistic paper trading platform. Practise on live NSE, BSE &amp; US markets with
              ₹10,00,000 virtual money — real data, virtual cash, real emotions, zero risk.
            </p>
            <div className="mt-4 overflow-hidden rounded-xl border border-border">
              { }
              <img src={IMAGES.mumbaiDusk} alt="Mumbai financial district skyline" className="h-28 w-full object-cover" loading="lazy" />
            </div>
          </div>
          {[
            { title: 'Product', links: [['Features', '/features'], ['Pricing', '/pricing'], ['Calculators', '/calculators'], ['Download App', '/download'], ['IPO Center', '/ipo'], ['Mutual Funds', '/mutual-funds']] },
            { title: 'Company', links: [['About Us', '/about'], ['Careers', '/careers'], ['Partners', '/partners'], ['Referral Program', '/referral'], ['Contact', '/contact'], ['FAQs', '/faq']] },
            { title: 'Legal & Trust', links: [['Security', '/security'], ['Terms & Conditions', '/legal/terms'], ['Privacy Policy', '/legal/privacy'], ['Risk Disclosure', '/legal/risk'], ['Investor Awareness', '/investor-awareness'], ['Grievance Redressal', '/legal/grievance']] },
          ].map(col => (
            <div key={col.title}>
              <h4 className="text-sm font-semibold">{col.title}</h4>
              <ul className="mt-3 space-y-2">
                {col.links.map(([label, to]) => (
                  <li key={to}>
                    <button onClick={() => navigate(to)} className={cn('text-sm text-muted-foreground transition-colors hover:text-primary')}>
                      {label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="border-t border-border">
          <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-5 text-xs text-muted-foreground sm:flex-row md:px-6">
            <p>© {new Date().getFullYear()} TradeSim Pro Technologies Pvt Ltd. All rights reserved.</p>
            <p>Educational simulator. Virtual money only — not a real broker, no SEBI registration, no real transactions.</p>
          </div>
        </div>
      </footer>
    </div>
  )
}
