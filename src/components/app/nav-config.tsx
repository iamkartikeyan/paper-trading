'use client'

/** Shared navigation model — sections available in the app shell + command palette. */
import {
  LayoutDashboard, Star, ArrowRightLeft, BookOpen, Wallet, Trophy, Bell, Shield,
  TrendingUp, Layers, IndianRupee, Boxes, PieChart, Building2, Landmark,
  CandlestickChart, Target, Filter, Newspaper, CalendarDays, BarChart3,
  GraduationCap, FlaskConical, Sparkles, Settings, LifeBuoy,
} from 'lucide-react'

export interface NavItem { to: string; label: string; icon: React.ElementType; badge?: string }
export interface NavGroup { title: string; items: NavItem[] }

export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Main',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/markets', label: 'Markets', icon: TrendingUp },
      { to: '/watchlists', label: 'Watchlists', icon: Star },
    ],
  },
  {
    title: 'Trading',
    items: [
      { to: '/orders', label: 'Orders', icon: ArrowRightLeft },
      { to: '/tradebook', label: 'Tradebook', icon: BookOpen },
      { to: '/positions', label: 'Positions', icon: Layers },
      { to: '/funds', label: 'Funds', icon: IndianRupee },
      { to: '/basket', label: 'Basket Orders', icon: Boxes },
    ],
  },
  {
    title: 'Invest',
    items: [
      { to: '/portfolio', label: 'Portfolio', icon: PieChart },
      { to: '/ipo', label: 'IPO', icon: Building2, badge: 'New' },
      { to: '/mutual-funds', label: 'Mutual Funds', icon: Landmark },
      { to: '/option-chain', label: 'Option Chain', icon: CandlestickChart },
      { to: '/strategies', label: 'F&O Strategies', icon: Target },
    ],
  },
  {
    title: 'Discover',
    items: [
      { to: '/screener', label: 'Screener', icon: Filter },
      { to: '/news', label: 'News & Research', icon: Newspaper },
      { to: '/calendar', label: 'Calendars', icon: CalendarDays },
      { to: '/leaderboard', label: 'Leaderboard', icon: Trophy },
    ],
  },
  {
    title: 'Insights',
    items: [
      { to: '/analytics', label: 'Analytics', icon: BarChart3 },
      { to: '/learn', label: 'Learn', icon: GraduationCap },
      { to: '/strategies#backtest', label: 'Backtesting', icon: FlaskConical },
    ],
  },
  {
    title: 'Account',
    items: [
      { to: '/alerts', label: 'Price Alerts', icon: Bell },
      { to: '/notifications', label: 'Notifications', icon: Sparkles },
      { to: '/settings', label: 'Settings', icon: Settings },
      { to: '/help', label: 'Help & Support', icon: LifeBuoy },
    ],
  },
]
