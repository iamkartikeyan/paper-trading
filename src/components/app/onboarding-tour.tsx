'use client'

/** Onboarding tour — animated 4-step spotlight (shown once, respects localStorage flag). */
import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useAuthStore } from '@/stores/auth-store'
import { navigate } from '@/lib/hash-router'
import { Button } from '@/components/ui/button'
import { X } from 'lucide-react'

const STEPS = [
  {
    title: 'Welcome to your trading floor',
    body: 'This is your dashboard — portfolio value, day P&L, indices, movers and real news. Every number you see is LIVE market data; only the money is virtual (₹10,00,000 to start).',
    cta: 'Next: search a stock',
    action: null as string | null,
  },
  {
    title: 'Find any stock in a keystroke',
    body: 'Press ⌘K (or Ctrl+K) anywhere to open the command palette. Search RELIANCE, INFY, AAPL — results come from the real market, and clicking one opens its live chart.',
    cta: 'Open the palette for me',
    action: 'palette',
  },
  {
    title: 'Place your first paper trade',
    body: 'Open any stock to see its candlestick chart, SMA overlays and live LTP. The order panel supports MARKET, LIMIT, SL and SL-M — with realistic charges (brokerage, STT, GST) shown before you confirm.',
    cta: 'Take me to RELIANCE',
    action: '/stock/RELIANCE.NS',
  },
  {
    title: 'Watch it fill in real time',
    body: 'Open orders are matched tick-by-tick against live prices. When one fills you get a toast, the orders page updates itself, and your portfolio value moves. That’s the whole game — real data, fake money, real emotions.',
    cta: "Let's trade",
    action: '/dashboard',
  },
]

export function OnboardingTour() {
  const user = useAuthStore(s => s.user)
  const [step, setStep] = useState<number | null>(null)

  useEffect(() => {
    if (!user) return
    const id = setTimeout(() => {
      const seen = localStorage.getItem(`tradesim-tour-${user.id}`)
      if (!seen) setStep(0)
    }, 700)
    return () => clearTimeout(id)
  }, [user])

  const finish = () => {
    if (user) localStorage.setItem(`tradesim-tour-${user.id}`, 'done')
    setStep(null)
  }

  if (step == null) return null
  const s = STEPS[step]

  const next = () => {
    if (s.action === 'palette') {
      finish()
      window.dispatchEvent(new Event('open-command-palette'))
      return
    }
    if (s.action) {
      finish()
      navigate(s.action)
      return
    }
    if (step < STEPS.length - 1) setStep(step + 1)
    else finish()
  }

  return (
    <AnimatePresence>
      <motion.div
        key="tour-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-[3px]"
        onClick={finish}
      />
      <motion.div
        key={`tour-${step}`}
        initial={{ opacity: 0, y: 24, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12 }}
        transition={{ type: 'spring', stiffness: 300, damping: 26 }}
        className="fixed bottom-24 left-1/2 z-[91] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 md:bottom-10"
        role="dialog"
        aria-label="onboarding tour"
      >
        <div className="glass relative rounded-2xl p-5 shadow-2xl shadow-black/60">
          <button onClick={finish} className="absolute right-3 top-3 text-muted-foreground hover:text-foreground" aria-label="skip tour"><X className="h-4 w-4" /></button>
          <div className="mb-2 flex gap-1.5">
            {STEPS.map((_, i) => (
              <span key={i} className={`h-1 w-6 rounded-full transition-colors ${i <= step ? 'bg-primary' : 'bg-white/15'}`} />
            ))}
          </div>
          <h3 className="font-[family-name:var(--font-display)] text-base font-bold">{s.title}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
          <div className="mt-4 flex items-center justify-between">
            <button onClick={finish} className="text-xs text-muted-foreground hover:text-foreground">Skip tour</button>
            <Button onClick={next} size="sm" className="gradient-primary text-foreground">{s.cta}</Button>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  )
}
