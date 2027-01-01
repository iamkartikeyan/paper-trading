'use client'

import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { ConnectionBadge } from './connection-badge'
import { CommandPalette } from './command-palette'
import { QuickOrderDialog } from './quick-order-dialog'
import { openQuickOrder } from '@/lib/quick-order'
import { NAV_GROUPS, type NavItem } from './nav-config'
import { BrandMark, BrandFullLogo } from './brand-logo'
import { ThemeToggle } from './theme-toggle'
import { useHashRoute, navigate } from '@/lib/hash-router'
import { useAuthStore } from '@/stores/auth-store'
import { useLiveStore } from '@/stores/live-store'
import { ensureSocket, authenticateSocket } from '@/lib/socket'
import { ensureRestFallback } from '@/lib/rest-fallback'
import { api } from '@/lib/api'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { timeAgo } from '@/lib/format'
import {
  LayoutDashboard, Star, ArrowRightLeft, BookOpen, Wallet, Trophy, Bell, Shield,
  Search, ChevronLeft, LogOut, Command, LineChart, CandlestickChart, Layers,
  PieChart, IndianRupee, Newspaper, Filter, CalendarDays, GraduationCap, BarChart3,
  Settings, LifeBuoy, Building2, Sparkles, Target, TrendingUp, Menu, Plus,
  Landmark, Boxes, Briefcase, MoreHorizontal, FlaskConical,
} from 'lucide-react'


export function AppShell({ children, onLogout }: { children: React.ReactNode; onLogout: () => void }) {
  const route = useHashRoute()
  const user = useAuthStore(s => s.user)
  const [collapsed, setCollapsed] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const notifications = useLiveStore(s => s.notifications)
  const alertTriggers = useLiveStore(s => s.alertTriggers)
  const istTime = useLiveStore(s => s.istTime)

  // boot the socket once shell mounts (authenticated area)
  useEffect(() => {
    const s = ensureSocket()
    ensureRestFallback() // if the socket can't reach the engine (mobile networks), REST keeps prices flowing
    const token = useAuthStore.getState().accessToken
    if (token && s.connected) authenticateSocket(token)
    const handler = () => {
      const t = useAuthStore.getState().accessToken
      if (t) authenticateSocket(t)
    }
    window.addEventListener('tradesim:reauth', handler)
    return () => window.removeEventListener('tradesim:reauth', handler)
  }, [])

  const isAdmin = user?.role === 'ADMIN'
  const active = (to: string) => {
    const base = to.split('#')[0]
    return route.path === base || route.path.startsWith(`${base}/`)
  }
  const unreadCount = notifications.length + alertTriggers.length

  return (
    <div className="app-bg flex min-h-screen flex-col text-foreground">
      <div className="flex flex-1">
        {/* ---------- Sidebar (desktop) ---------- */}
        <TooltipProvider delayDuration={0}>
          <motion.aside
            animate={{ width: collapsed ? 64 : 228 }}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            className="sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-sidebar/85 backdrop-blur-xl md:flex"
          >
            <div className="flex h-20 items-center gap-2.5 px-4">
              {collapsed ? (
                <BrandMark size={42} className="mx-auto shrink-0 drop-shadow-sm" />
              ) : (
                <motion.div initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="min-w-0">
                  <BrandFullLogo height={44} />
                  <div className="mt-1 text-xs text-muted-foreground">Live markets · Virtual money</div>
                </motion.div>
              )}
            </div>

            <nav className="nice-scroll flex-1 space-y-4 overflow-y-auto px-2.5 py-3" aria-label="primary">
              {NAV_GROUPS.map(group => (
                <div key={group.title}>
                  {!collapsed && <div className="px-3 pb-1.5 text-xs font-medium text-muted-foreground">{group.title}</div>}
                  {collapsed && group.title !== 'Main' && <div className="mx-auto my-2 h-px w-6 bg-border" />}
                  <div className="space-y-0.5">
                    {group.items.map(item => (
                      <NavButton key={item.to} item={item} isActive={active(item.to)} collapsed={collapsed} />
                    ))}
                  </div>
                </div>
              ))}
              {isAdmin && (
                <>
                  {collapsed ? <div className="mx-auto my-2 h-px w-6 bg-border" /> : <div className="px-3 pb-1.5 text-xs font-medium text-muted-foreground">Admin</div>}
                  <div className="space-y-0.5">
                    <NavButton item={{ to: '/admin', label: 'Admin Panel', icon: Shield }} isActive={active('/admin')} collapsed={collapsed} />
                  </div>
                </>
              )}
            </nav>

            <div className="space-y-2 border-t border-border p-3">
              <div className={cn('flex items-center gap-2', collapsed && 'justify-center')}>
                <ConnectionBadge compact={collapsed} />
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  onClick={() => setCollapsed(v => !v)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                >
                  <motion.span animate={{ rotate: collapsed ? 180 : 0 }}>
                    <ChevronLeft className="h-4 w-4" />
                  </motion.span>
                </button>
                <button
                  onClick={onLogout}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-down/10 hover:text-down"
                  aria-label="Log out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </motion.aside>
        </TooltipProvider>

        {/* ---------- Main column ---------- */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Topbar */}
          <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur-xl md:px-6">
            <div className="flex items-center md:hidden">
              <BrandFullLogo height={28} />
            </div>

            <button
              onClick={() => window.dispatchEvent(new Event('open-command-palette'))}
              className="group hidden h-9 min-w-[280px] items-center gap-2.5 rounded-xl border border-border bg-muted/60 px-3 text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground md:flex lg:flex-1"
            >
              <Search className="h-4 w-4" />
              <span className="flex-1 text-left">Search stocks, pages, actions…</span>
              <kbd className="flex items-center gap-0.5 rounded border border-border bg-muted px-1.5 py-0.5 text-[11px]">
                <Command className="h-2.5 w-2.5" />K
              </kbd>
            </button>

            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => openQuickOrder(undefined, 'BUY')}
                className="gradient-primary inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold shadow-xs transition-opacity hover:opacity-95"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Buy / Sell</span>
                <span className="sm:hidden">Order</span>
              </button>
              {istTime && <span className="hidden text-[11px] tabular-nums text-muted-foreground lg:block">IST {istTime}</span>}
              <div className="md:hidden">
                <ConnectionBadge compact />
              </div>
              <button
                onClick={() => window.dispatchEvent(new Event('open-command-palette'))}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-muted/60 text-muted-foreground md:hidden"
                aria-label="Search"
              >
                <Search className="h-4 w-4" />
              </button>

              {/* Notifications */}
              <Popover>
                <PopoverTrigger asChild>
                  <button className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-muted/60 text-muted-foreground transition-colors hover:text-foreground" aria-label="Notifications">
                    <Bell className="h-4 w-4" />
                    {unreadCount > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-down px-1 text-[11px] font-bold text-white">
                        {unreadCount > 9 ? '9+' : unreadCount}
                      </span>
                    )}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 border-border bg-popover p-0 backdrop-blur-xl">
                  <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
                    <span className="text-sm font-semibold">Notifications</span>
                    <button
                      className="text-[11px] text-primary hover:underline"
                      onClick={() => navigate('/notifications')}
                    >
                      View all
                    </button>
                  </div>
                  <div className="nice-scroll max-h-80 overflow-y-auto p-1.5">
                    {unreadCount === 0 && <p className="px-2 py-6 text-center text-xs text-muted-foreground">No notifications yet — fills and alerts land here in real time.</p>}
                    {alertTriggers.map(a => (
                      <div key={a.id} className="rounded-lg px-2.5 py-2 hover:bg-muted">
                        <p className="text-xs font-medium">
                          <span className="text-amber-accent">Alert</span> · {a.symbol} {a.condition === 'ABOVE' ? 'crossed above' : 'fell below'} ₹{a.price}
                        </p>
                        <p className="num text-[11px] text-muted-foreground">LTP ₹{Number(a.ltp).toFixed(2)} · {timeAgo(a.at)}</p>
                      </div>
                    ))}
                    {notifications.slice(0, 12).map(n => (
                      <div key={`${n.id}-${n.ts}`} className="rounded-lg px-2.5 py-2 hover:bg-muted">
                        <p className="text-xs font-medium">{n.title}</p>
                        <p className="text-[11px] text-muted-foreground">{n.body} · {timeAgo(n.ts)}</p>
                      </div>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>

              <ThemeToggle />

              <Popover>
                <PopoverTrigger asChild>
                  <button className="flex items-center gap-2 rounded-xl border border-border bg-muted/60 py-1 pl-1 pr-2.5 transition-colors hover:border-primary/40" aria-label="Account">
                    <Avatar className="h-7 w-7">
                      <AvatarFallback className="gradient-primary text-[11px] font-bold text-white">
                        {user?.name?.slice(0, 1).toUpperCase() ?? 'U'}
                      </AvatarFallback>
                    </Avatar>
                    <span className="hidden max-w-[110px] truncate text-xs font-medium sm:block">{user?.name}</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-56 border-border bg-popover p-1.5 backdrop-blur-xl">
                  <div className="px-2.5 py-2">
                    <p className="truncate text-sm font-medium">{user?.name}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{user?.email}</p>
                  </div>
                  <div className="my-1 h-px bg-border" />
                  {[
                    { label: 'My Profile', icon: Settings, to: '/settings' },
                    { label: 'Funds & Ledger', icon: IndianRupee, to: '/funds' },
                    { label: 'Analytics & Reports', icon: BarChart3, to: '/analytics' },
                    { label: 'Help & Support', icon: LifeBuoy, to: '/help' },
                  ].map(m => (
                    <button
                      key={m.to}
                      onClick={() => navigate(m.to)}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <m.icon className="h-4 w-4" /> {m.label}
                    </button>
                  ))}
                  <div className="my-1 h-px bg-border" />
                  <button
                    onClick={async () => {
                      try {
                        await api('/api/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken: useAuthStore.getState().refreshToken }) })
                      } catch {
                        /* session cleanup is best-effort */
                      }
                      onLogout()
                      toast.success('Signed out')
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-down/10 hover:text-down"
                  >
                    <LogOut className="h-4 w-4" /> Log out
                  </button>
                </PopoverContent>
              </Popover>
            </div>
          </header>

          {/* Content */}
          <main className="flex-1 px-4 pb-24 pt-5 md:px-6 md:pb-10">{children}</main>
        </div>
      </div>

      {/* ---------- Bottom nav (mobile) ---------- */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex items-stretch justify-around border-t border-border bg-sidebar/97 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden" aria-label="mobile">
        {[
          { to: '/dashboard', label: 'Home', icon: LayoutDashboard },
          { to: '/markets', label: 'Markets', icon: TrendingUp },
          { to: '/portfolio', label: 'Portfolio', icon: PieChart },
          { to: '/orders', label: 'Orders', icon: ArrowRightLeft },
        ].map(item => {
          const isActive = active(item.to)
          return (
            <button
              key={item.to}
              onClick={() => navigate(item.to)}
              className={cn('relative flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium', isActive ? 'text-primary' : 'text-muted-foreground')}
              aria-current={isActive ? 'page' : undefined}
            >
              {isActive && <motion.span layoutId="mobile-active" className="absolute top-0 h-0.5 w-8 rounded-full bg-primary" />}
              <item.icon className="h-5 w-5" />
              {item.label}
            </button>
          )
        })}
        <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
          <SheetTrigger asChild>
            <button className="relative flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted-foreground" aria-label="More sections">
              <MoreHorizontal className="h-5 w-5" />
              More
            </button>
          </SheetTrigger>
          <SheetContent side="bottom" className="h-[70vh] border-border bg-background p-0">
            <SheetTitle className="px-5 pt-5 text-left font-[family-name:var(--font-display)] text-lg font-bold">All Sections</SheetTitle>
            <div className="nice-scroll h-[calc(70vh-64px)] overflow-y-auto px-4 pb-8 pt-3">
              {NAV_GROUPS.map(group => (
                <div key={group.title} className="mb-5">
                  <div className="px-1 pb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{group.title}</div>
                  <div className="grid grid-cols-2 gap-2">
                    {group.items.map(item => (
                      <button
                        key={item.to}
                        onClick={() => {
                          navigate(item.to)
                          setMoreOpen(false)
                        }}
                        className={cn(
                          'flex items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-3 text-left text-[13px] font-medium transition-colors',
                          active(item.to) ? 'border-primary/40 text-primary' : 'text-foreground hover:bg-muted'
                        )}
                      >
                        <item.icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </SheetContent>
        </Sheet>
      </nav>

      <CommandPalette isAdmin={isAdmin} />
      <QuickOrderDialog />
    </div>
  )
}

/** Sidebar nav button — module-level so it is never recreated during render. */
function NavButton({ item, isActive, collapsed }: { item: NavItem; isActive: boolean; collapsed: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          onClick={() => navigate(item.to)}
          aria-current={isActive ? 'page' : undefined}
          className={cn(
            'relative flex w-full items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors',
            isActive ? 'text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          )}
        >
          {isActive && (
            <motion.span
              layoutId="sidebar-active"
              className="absolute inset-0 -z-10 rounded-xl border border-primary/25 bg-primary/10"
              transition={{ type: 'spring', stiffness: 350, damping: 32 }}
            />
          )}
          <item.icon className={cn('h-[17px] w-[17px] shrink-0')} />
          {!collapsed && <span className="truncate">{item.label}</span>}
          {!collapsed && item.badge && (
            <span className="ml-auto rounded-full bg-primary/15 px-1.5 py-0.5 text-[11px] font-bold text-primary">{item.badge}</span>
          )}
        </button>
      </TooltipTrigger>
      {collapsed && <TooltipContent side="right">{item.label}</TooltipContent>}
    </Tooltip>
  )
}
