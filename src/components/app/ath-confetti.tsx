'use client'

/** Classy confetti when the portfolio hits a new all-time high (client-detected from live totals). */
import { useEffect, useRef, useState } from 'react'
import { useLiveStore } from '@/stores/live-store'
import { useAuthStore } from '@/stores/auth-store'
import confetti from 'canvas-confetti'

const INITIAL_CAPITAL = 1000000

export function AthConfetti() {
  const totals = useLiveStore(s => s.portfolioTotals)
  const user = useAuthStore(s => s.user)
  const athRef = useRef<number>(INITIAL_CAPITAL)
  const [showBanner, setShowBanner] = useState(false)
  const [athShown, setAthShown] = useState(INITIAL_CAPITAL)
  const firedRef = useRef<number>(0)

  useEffect(() => {
    if (!user || !totals) return
    const value = Number(totals.totalValue)
    // require a meaningful margin above the previous high (₹1000) and rate-limit to once per 10 min
    if (value > athRef.current + 1000 && value > INITIAL_CAPITAL && Date.now() - firedRef.current > 10 * 60 * 1000) {
      athRef.current = value
      firedRef.current = Date.now()
      // small, classy burst — two corners
      confetti({ particleCount: 60, spread: 60, origin: { x: 0.15, y: 0.7 }, colors: ['#10b981', '#f59e0b', '#0ea5e9', '#e7ecf5'], disableForReducedMotion: true })
      confetti({ particleCount: 60, spread: 60, origin: { x: 0.85, y: 0.7 }, colors: ['#10b981', '#f59e0b', '#0ea5e9', '#e7ecf5'], disableForReducedMotion: true })
      setTimeout(() => setShowBanner(true), 0)
      setTimeout(() => setShowBanner(false), 6000)
    } else if (value > athRef.current) {
      athRef.current = value
    }
  }, [totals, user])

  if (!showBanner) return null
  return (
    <div className="pointer-events-none fixed left-1/2 top-20 z-[80] -translate-x-1/2">
      <div className="gradient-primary rounded-full px-5 py-2.5 text-sm font-bold text-foreground shadow-2xl shadow-emerald-900/50">
        🏆 New all-time high! Portfolio crossed ₹{(athShown / 100000).toFixed(2)}L
      </div>
    </div>
  )
}
