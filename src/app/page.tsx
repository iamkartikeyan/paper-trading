'use client'

/**
 * TradeSim Pro — SPA root.
 * The sandbox exposes a single Next.js route ("/"); the multi-view experience
 * runs inside it via hash routing with animated view transitions.
 *
 * Public:   / (landing), /about, /features, /pricing, /contact, /careers, … /legal/*
 * Auth:     none — silent demo auto-login on boot (login/signup UI removed)
 * App:      /dashboard, /markets, /stock/:symbol, /watchlists, /orders, …
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Activity } from 'lucide-react'
import { useHashRoute } from '@/lib/hash-router'
import { useAuthStore } from '@/stores/auth-store'
import { runDemoLogin } from '@/lib/auto-login'
import { AppShell } from '@/components/app/shell'
import { PublicShell } from '@/components/app/public-shell'
import { LandingView } from '@/components/app/views/landing-view'
import { MarketingView } from '@/components/app/views/marketing-view'
import { DashboardView } from '@/components/app/views/dashboard-view'
import { MarketsView } from '@/components/app/views/markets-view'
import { WatchlistView } from '@/components/app/views/watchlist-view'
import { StockView } from '@/components/app/views/stock-view'
import { OrdersView } from '@/components/app/views/orders-view'
import { TradebookView } from '@/components/app/views/tradebook-view'
import { PortfolioView } from '@/components/app/views/portfolio-view'
import { PositionsView } from '@/components/app/views/positions-view'
import { FundsView } from '@/components/app/views/funds-view'
import { AlertsView } from '@/components/app/views/alerts-view'
import { NotificationsView } from '@/components/app/views/notifications-view'
import { LeaderboardView } from '@/components/app/views/leaderboard-view'
import { AdminView } from '@/components/app/views/admin-view'
import { BasketView } from '@/components/app/views/basket-view'
import { OptionChainView } from '@/components/app/views/option-chain-view'
import { StrategiesView } from '@/components/app/views/strategies-view'
import { IpoView } from '@/components/app/views/ipo-view'
import { MutualFundsView } from '@/components/app/views/mutual-funds-view'
import { NewsView } from '@/components/app/views/news-view'
import { ScreenerView } from '@/components/app/views/screener-view'
import { AnalyticsView } from '@/components/app/views/analytics-view'
import { CalendarView } from '@/components/app/views/calendar-view'
import { LearnView } from '@/components/app/views/learn-view'
import { HelpView } from '@/components/app/views/help-view'
import { SettingsView } from '@/components/app/views/settings-view'
import { OnboardingTour } from '@/components/app/onboarding-tour'
import { AthConfetti } from '@/components/app/ath-confetti'
import { TradeToastBridge } from '@/components/app/trade-toast-bridge'
import { ensureSocket } from '@/lib/socket'
import { ensureRestFallback } from '@/lib/rest-fallback'

const PUBLIC_ROUTES = ['/', '/about', '/features', '/pricing', '/calculators', '/contact', '/careers', '/partners', '/security', '/faq', '/download', '/investor-awareness', '/referral', '/terms', '/privacy', '/legal']

export default function Home() {
  const route = useHashRoute()
  const user = useAuthStore(s => s.user)
  const accessToken = useAuthStore(s => s.accessToken)
  const setTokens = useAuthStore(s => s.setTokens)
  const logout = useAuthStore(s => s.logout)

  // Stable first paint on server AND client — kills the React #418 hydration
  // mismatch (SSR has no hash; client parses #/login etc. and rendered a
  // different tree). We show a deterministic boot screen until mounted.
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    const t = window.setTimeout(() => setMounted(true), 0)
    return () => window.clearTimeout(t)
  }, [])

  // OAuth callback hands tokens over the hash
  useEffect(() => {
    if (route.path === '/oauth-callback') {
      const access = route.query.get('access')
      const refresh = route.query.get('refresh')
      if (access && refresh) {
        ensureSocket()
        try {
          const payload = JSON.parse(atob(access.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
          setTokens(access, refresh, { id: payload.sub, email: payload.email, name: payload.name, role: payload.role })
        } catch {
          /* fallthrough */
        }
        window.location.hash = '#/dashboard'
      }
    }
  }, [route.path, route.query, setTokens])

  const isPublicRoute = PUBLIC_ROUTES.includes(route.path) || route.path.startsWith('/legal/') || route.path.startsWith('/download')
  const authed = !!(user && accessToken)

  // ---------- silent demo auto-login (no login/signup UI anywhere) ----------
  const [autoState, setAutoState] = useState<'idle' | 'loading' | 'failed'>('idle')
  const autoStartedRef = useRef(false)
  useEffect(() => {
    if (autoStartedRef.current) return
    autoStartedRef.current = true
    if (!accessToken) {
      setAutoState('loading')
      void runDemoLogin().then(ok => setAutoState(ok ? 'idle' : 'failed'))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const retryAutoLogin = () => {
    setAutoState('loading')
    void runDemoLogin().then(ok => setAutoState(ok ? 'idle' : 'failed'))
  }

  // routing guards: authed users skip the landing; guests without an active
  // auto-login (e.g. after logout) are pushed to the landing, whose single
  // "Enter App" CTA re-runs the silent demo login
  useEffect(() => {
    if (authed) {
      if (route.path === '/') window.location.hash = '#/dashboard'
    } else if (autoState === 'idle' && route.path !== '/' && !isPublicRoute) {
      window.location.hash = '#/'
    }
  }, [authed, autoState, isPublicRoute, route.path])

  // REST fallback watchdog — real prices keep flowing even when the websocket
  // can't connect (mobile networks, proxies). Runs for the whole app lifetime.
  useEffect(() => {
    ensureRestFallback()
  }, [])

  // keep socket auth fresh after token refresh
  useEffect(() => {
    if (authed) {
      window.dispatchEvent(new Event('tradesim:reauth'))
    }
  }, [authed, accessToken])

  const viewKey = useMemo(() => {
    if (isPublicRoute) return route.path
    if (route.segments[0] === 'stock') return `stock-${route.segments[1] ?? ''}`
    return route.path
  }, [route.path, route.segments, isPublicRoute])

  const fade = {
    initial: { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -8 },
    transition: { duration: 0.25, ease: 'easeOut' as const },
  }

  // ---------- deterministic boot shell (server + client first render identical) ----------
  if (!mounted) {
    return (
      <div className="app-bg flex min-h-screen flex-col text-foreground">
        <div className="flex flex-1 items-center justify-center">
          <div className="flex flex-col items-center gap-4">
            <div className="gradient-primary flex h-14 w-14 items-center justify-center rounded-2xl shadow-xl shadow-emerald-900/50">
              <Activity className="h-7 w-7 text-foreground" strokeWidth={2.5} />
            </div>
            <p className="font-[family-name:var(--font-display)] text-lg font-semibold">TradeSim Pro</p>
            <p className="text-xs tracking-wide text-muted-foreground">Loading your trading floor…</p>
          </div>
        </div>
      </div>
    )
  }

  // ---------- silent demo auto-login in flight / failed ----------
  if (!authed && autoState === 'loading') {
    return (
      <div className="app-bg flex min-h-screen flex-col text-foreground">
        <div className="flex flex-1 items-center justify-center">
          <div className="flex flex-col items-center gap-4">
            <div className="gradient-primary flex h-14 w-14 animate-pulse items-center justify-center rounded-2xl shadow-xl shadow-emerald-900/50">
              <Activity className="h-7 w-7 text-foreground" strokeWidth={2.5} />
            </div>
            <p className="font-[family-name:var(--font-display)] text-lg font-semibold">TradeSim Pro</p>
            <p className="text-xs tracking-wide text-muted-foreground">Connecting to market data…</p>
          </div>
        </div>
      </div>
    )
  }
  if (!authed && autoState === 'failed') {
    return (
      <div className="app-bg flex min-h-screen flex-col text-foreground">
        <div className="flex flex-1 items-center justify-center px-4">
          <div className="glass flex flex-col items-center gap-4 rounded-2xl border border-border px-8 py-10 text-center">
            <div className="gradient-primary flex h-12 w-12 items-center justify-center rounded-2xl shadow-lg shadow-emerald-900/50">
              <Activity className="h-6 w-6 text-foreground" strokeWidth={2.5} />
            </div>
            <p className="font-[family-name:var(--font-display)] text-lg font-semibold">Connecting to market data…</p>
            <p className="max-w-xs text-sm text-muted-foreground">We couldn&apos;t start your demo session. Check your connection and try again.</p>
            <button
              onClick={retryAutoLogin}
              className="gradient-primary h-10 rounded-xl px-6 text-sm font-bold text-white shadow-lg shadow-emerald-900/30 transition-transform hover:scale-[1.02] active:scale-[0.98]"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ---------- public marketing pages ----------
  if (!authed && isPublicRoute) {
    return (
      <PublicShell>
        <AnimatePresence mode="wait">
          <motion.div key={viewKey} {...fade}>
            {route.path === '/' && <LandingView />}
            {route.path.startsWith('/legal/') && <MarketingView page={`legal-${route.segments[1] ?? 'terms'}`} />}
            {route.path !== '/' && !route.path.startsWith('/legal/') && <MarketingView page={route.path.replace('/', '')} />}
          </motion.div>
        </AnimatePresence>
      </PublicShell>
    )
  }

  // ---------- app (authenticated) ----------
  return (
    <AppShell onLogout={logout}>
      <AnimatePresence mode="wait">
        <motion.div key={viewKey} {...fade}>
          {route.path === '/dashboard' && <DashboardView />}
          {route.path === '/markets' && <MarketsView />}
          {route.path === '/watchlists' && <WatchlistView />}
          {route.segments[0] === 'stock' && <StockView symbol={decodeURIComponent(route.segments[1] ?? '')} />}
          {route.path === '/orders' && <OrdersView />}
          {route.path === '/tradebook' && <TradebookView />}
          {route.path === '/portfolio' && <PortfolioView />}
          {route.path === '/positions' && <PositionsView />}
          {route.path === '/funds' && <FundsView />}
          {route.path === '/basket' && <BasketView />}
          {route.path === '/option-chain' && <OptionChainView />}
          {route.path === '/strategies' && <StrategiesView />}
          {route.path === '/ipo' && <IpoView />}
          {route.path === '/mutual-funds' && <MutualFundsView />}
          {route.path === '/news' && <NewsView />}
          {route.path === '/screener' && <ScreenerView />}
          {route.path === '/analytics' && <AnalyticsView />}
          {route.path === '/calendar' && <CalendarView />}
          {route.path === '/learn' && <LearnView />}
          {route.path === '/alerts' && <AlertsView />}
          {route.path === '/notifications' && <NotificationsView />}
          {route.path === '/leaderboard' && <LeaderboardView />}
          {route.path === '/settings' && <SettingsView onLogout={logout} />}
          {route.path === '/help' && <HelpView />}
          {route.path === '/api' && <DashboardView />}
          {route.path === '/admin' && user?.role === 'ADMIN' && <AdminView />}
          {!['/markets', '/watchlists', '/orders', '/tradebook', '/portfolio', '/positions', '/funds', '/basket', '/option-chain', '/strategies', '/ipo', '/mutual-funds', '/news', '/screener', '/analytics', '/calendar', '/learn', '/alerts', '/notifications', '/leaderboard', '/settings', '/help', '/api', '/admin'].includes(route.path) && route.segments[0] !== 'stock' && <DashboardView />}
        </motion.div>
      </AnimatePresence>
      <OnboardingTour />
      <AthConfetti />
      <TradeToastBridge />
    </AppShell>
  )
}
