'use client'

/**
 * Hash router — the sandbox exposes a single Next.js route ("/"), so the full
 * multi-view experience runs as a hash-routed SPA inside it.
 * Routes: #/dashboard #/watchlists #/stock/:symbol #/orders #/tradebook
 *         #/portfolio #/leaderboard #/alerts #/admin #/oauth-callback
 *         (+ public marketing routes: #/ #/about #/features #/pricing …)
 * No #/login or #/signup — silent demo auto-login is the only way in.
 */
import { useEffect, useState, useCallback } from 'react'

export interface Route {
  path: string
  segments: string[]
  query: URLSearchParams
  raw: string
}

function parseHash(): Route {
  // No hash = first visit → landing page (marketing). Authed users are
  // bounced to #/dashboard by the guard in page.tsx, guests see the landing.
  const raw = window.location.hash.replace(/^#/, '') || '/'
  const [pathPart, queryPart] = raw.split('?')
  const path = pathPart.startsWith('/') ? pathPart : `/${pathPart}`
  return {
    path,
    segments: path.split('/').filter(Boolean),
    query: new URLSearchParams(queryPart ?? ''),
    raw,
  }
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => (typeof window === 'undefined' ? { path: '/dashboard', segments: ['dashboard'], query: new URLSearchParams(), raw: '/dashboard' } : parseHash()))

  useEffect(() => {
    const onChange = () => setRoute(parseHash())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])

  return route
}

export function navigate(to: string, opts?: { replace?: boolean }): void {
  const target = `#${to.startsWith('/') ? to : `/${to}`}`
  if (opts?.replace) {
    window.history.replaceState(null, '', target)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else if (window.location.hash === target) {
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    window.location.hash = target
  }
}

export function useNavigate() {
  return useCallback((to: string, opts?: { replace?: boolean }) => navigate(to, opts), [])
}

export function goStock(symbol: string, timeframe?: string): void {
  const current = typeof window !== 'undefined' ? parseHash() : null
  const tf = timeframe ?? (current?.segments[0] === 'stock' ? current.query.get('tf') : null)
  const suffix = tf ? `?tf=${encodeURIComponent(tf)}` : ''
  navigate(`/stock/${encodeURIComponent(symbol)}${suffix}`)
}
