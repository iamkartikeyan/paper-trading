'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * Spring count-up: tweens a number from its previous value to the next
 * (used for portfolio values and P&L that tick in live).
 */
export function useCountUp(target: number, opts?: { duration?: number; reduced?: boolean }): number {
  const duration = opts?.duration ?? 700
  const [display, setDisplay] = useState(target)
  const fromRef = useRef(target)
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    const reduce = opts?.reduced ?? (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    if (reduce || fromRef.current === target) {
      fromRef.current = target
      const id = setTimeout(() => setDisplay(target), 0)
      return () => clearTimeout(id)
    }
    const from = fromRef.current
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      // ease-out cubic
      const eased = 1 - Math.pow(1 - t, 3)
      setDisplay(from + (target - from) * eased)
      if (t < 1) rafRef.current = requestAnimationFrame(step)
      else fromRef.current = target
    }
    rafRef.current = requestAnimationFrame(step)
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      fromRef.current = target
    }
  }, [target, duration])

  return display
}

/** flash direction on value change: 'up' | 'down' | null (auto-clears) */
export function useFlash(value: number | null | undefined, timeoutMs = 500): 'up' | 'down' | null {
  const [flash, setFlash] = useState<'up' | 'down' | null>(null)
  const prev = useRef<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (value == null || !Number.isFinite(value)) return
    const prevVal = prev.current
    prev.current = value
    if (prevVal != null && value !== prevVal) {
      // deferred state updates (not synchronous within the effect body)
      const dir = value > prevVal ? 'up' : 'down'
      const raf = setTimeout(() => setFlash(dir), 0)
      const clear = setTimeout(() => setFlash(null), timeoutMs)
      return () => {
        clearTimeout(raf)
        clearTimeout(clear)
      }
    }
  }, [value, timeoutMs])

  return flash
}
