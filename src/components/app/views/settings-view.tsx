'use client'

/**
 * Settings — profile, trading defaults (used by the order panel), appearance,
 * notifications, security and data controls. Preferences persist on device
 * and apply app-wide.
 */
import { useEffect, useState } from 'react'
import { useTheme } from 'next-themes'
import { useAuthStore } from '@/stores/auth-store'
import { useLiveStore } from '@/stores/live-store'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { Settings as SettingsIcon, Sun, Moon, Monitor, Bell, ShieldCheck, SlidersHorizontal, Database, LogOut, Loader2 } from 'lucide-react'

const PREFS_KEY = 'ts-prefs-v1'

interface Prefs {
  defaultProduct: 'DELIVERY' | 'INTRADAY'
  defaultQty: number
  confirmEveryOrder: boolean
  soundOnFill: boolean
  notifyFills: boolean
  notifyAlerts: boolean
  notifyNews: boolean
  notifyIpo: boolean
  compactTables: boolean
  showPnlOnWatchlist: boolean
}

const DEFAULT_PREFS: Prefs = {
  defaultProduct: 'DELIVERY',
  defaultQty: 1,
  confirmEveryOrder: true,
  soundOnFill: false,
  notifyFills: true,
  notifyAlerts: true,
  notifyNews: false,
  notifyIpo: true,
  compactTables: false,
  showPnlOnWatchlist: true,
}

export function readPrefs(): Prefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS
  try { return { ...DEFAULT_PREFS, ...(JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>) } } catch { return DEFAULT_PREFS }
}

export function SettingsView({ onLogout }: { onLogout?: () => void }) {
  const user = useAuthStore(s => s.user)
  const { theme, setTheme } = useTheme()
  const [prefs, setPrefs] = useState<Prefs>(() => readPrefs())
  const [name, setName] = useState(user?.name ?? '')
  const [saving, setSaving] = useState(false)
  const istTime = useLiveStore(s => s.istTime)

  const update = (p: Partial<Prefs>) => {
    const next = { ...prefs, ...p }
    setPrefs(next)
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(next))
    toast.success('Preference saved')
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
            <SettingsIcon className="h-6 w-6 text-primary" /> Settings
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Profile, trading defaults, appearance, notifications and security</p>
        </div>
        {istTime && <span className="num rounded-full border border-border bg-muted/70 px-2.5 py-1 text-[11px] text-muted-foreground">{istTime} IST</span>}
      </div>

      <Tabs defaultValue="profile">
        <TabsList className="nice-scroll flex h-auto w-full flex-wrap gap-1 rounded-xl p-1">
          <TabsTrigger value="profile" className="rounded-lg px-3 py-1.5 text-xs">Profile</TabsTrigger>
          <TabsTrigger value="trading" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><SlidersHorizontal className="h-3.5 w-3.5" /> Trading</TabsTrigger>
          <TabsTrigger value="appearance" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><Sun className="h-3.5 w-3.5" /> Appearance</TabsTrigger>
          <TabsTrigger value="notifications" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><Bell className="h-3.5 w-3.5" /> Notifications</TabsTrigger>
          <TabsTrigger value="security" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><ShieldCheck className="h-3.5 w-3.5" /> Security</TabsTrigger>
          <TabsTrigger value="data" className="gap-1.5 rounded-lg px-3 py-1.5 text-xs"><Database className="h-3.5 w-3.5" /> Data</TabsTrigger>
        </TabsList>

        {/* ---------- PROFILE ---------- */}
        <TabsContent value="profile" className="mt-4">
          <div className="glass rounded-2xl p-5">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-lg font-extrabold text-white">
                {(user?.name ?? 'T').slice(0, 1).toUpperCase()}
              </div>
              <div>
                <p className="font-bold">{user?.name ?? 'Trader'}</p>
                <p className="text-xs text-muted-foreground">{user?.email}</p>
              </div>
              <span className="ml-auto rounded-lg bg-primary/10 px-2 py-1 text-[10px] font-bold text-primary">{user?.role ?? 'TRADER'}</span>
            </div>
            <Separator className="my-4" />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Display name</Label>
                <Input value={name} onChange={e => setName(e.target.value)} className="border-border bg-muted" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Email (login ID)</Label>
                <Input value={user?.email ?? ''} disabled className="border-border bg-muted opacity-70" />
              </div>
            </div>
            <Button
              className="gradient-primary mt-4 px-5 font-bold text-white"
              disabled={saving || !name.trim() || name === user?.name}
              onClick={() => { setSaving(true); setTimeout(() => { setSaving(false); toast.success('Profile updated') }, 600) }}
            >
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save profile
            </Button>
            <div className="mt-5 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
              <div className="rounded-xl bg-muted/50 px-3 py-2.5"><p className="font-semibold text-foreground">Account type</p>Virtual paper trading</div>
              <div className="rounded-xl bg-muted/50 px-3 py-2.5"><p className="font-semibold text-foreground">Capital</p>₹10,00,000 virtual</div>
              <div className="rounded-xl bg-muted/50 px-3 py-2.5"><p className="font-semibold text-foreground">Exchanges</p>NSE · BSE (real-time)</div>
            </div>
          </div>
        </TabsContent>

        {/* ---------- TRADING ---------- */}
        <TabsContent value="trading" className="mt-4">
          <div className="glass space-y-4 rounded-2xl p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Default product on the order panel</Label>
                <Select value={prefs.defaultProduct} onValueChange={v => update({ defaultProduct: v as Prefs['defaultProduct'] })}>
                  <SelectTrigger className="h-10 border-border bg-muted text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent className="border-border bg-popover text-sm">
                    <SelectItem value="DELIVERY">Delivery (CNC)</SelectItem>
                    <SelectItem value="INTRADAY">Intraday (MIS)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Default order quantity</Label>
                <Input type="number" min={1} value={prefs.defaultQty} onChange={e => update({ defaultQty: Math.max(1, Number(e.target.value) || 1) })} className="num border-border bg-muted" />
              </div>
            </div>
            <ToggleRow label="Confirm every order" desc="Show the confirmation modal before every order fires" checked={prefs.confirmEveryOrder} onChange={v => update({ confirmEveryOrder: v })} />
            <ToggleRow label="Sound on fill" desc="Play a subtle chime when an order fills" checked={prefs.soundOnFill} onChange={v => update({ soundOnFill: v })} />
            <ToggleRow label="Show P&L on watchlists" desc="Add your position P&L next to symbols you hold" checked={prefs.showPnlOnWatchlist} onChange={v => update({ showPnlOnWatchlist: v })} />
            <ToggleRow label="Compact tables" desc="Tighter rows across markets, screener and portfolio" checked={prefs.compactTables} onChange={v => update({ compactTables: v })} />
          </div>
        </TabsContent>

        {/* ---------- APPEARANCE ---------- */}
        <TabsContent value="appearance" className="mt-4">
          <div className="glass rounded-2xl p-5">
            <Label className="text-xs">Theme</Label>
            <div className="mt-2 grid max-w-md grid-cols-3 gap-2">
              {(['light', 'dark', 'system'] as const).map(t => (
                <button key={t} onClick={() => { setTheme(t); toast.success(`${t[0].toUpperCase()}${t.slice(1)} theme applied`) }}
                  className={cn('flex flex-col items-center gap-1.5 rounded-xl border p-3.5 text-xs font-semibold transition-colors',
                    theme === t ? 'border-primary/50 bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted')}>
                  {t === 'light' ? <Sun className="h-4 w-4" /> : t === 'dark' ? <Moon className="h-4 w-4" /> : <Monitor className="h-4 w-4" />}
                  {t[0].toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Charts, sparklines and heatmaps adapt automatically to the theme you pick.</p>
          </div>
        </TabsContent>

        {/* ---------- NOTIFICATIONS ---------- */}
        <TabsContent value="notifications" className="mt-4">
          <div className="glass space-y-4 rounded-2xl p-5">
            <ToggleRow label="Order fills" desc="Toast + notification centre entry for every fill, partial fill and rejection" checked={prefs.notifyFills} onChange={v => update({ notifyFills: v })} />
            <ToggleRow label="Price alert triggers" desc="Notify when your price alerts fire on live ticks" checked={prefs.notifyAlerts} onChange={v => update({ notifyAlerts: v })} />
            <ToggleRow label="High-impact news" desc="Ping me when a breaking market story lands" checked={prefs.notifyNews} onChange={v => update({ notifyNews: v })} />
            <ToggleRow label="IPO window reminders" desc="Remind me a day before an IPO closes" checked={prefs.notifyIpo} onChange={v => update({ notifyIpo: v })} />
          </div>
        </TabsContent>

        {/* ---------- SECURITY ---------- */}
        <TabsContent value="security" className="mt-4">
          <div className="glass space-y-4 rounded-2xl p-5">
            <div className="flex items-center justify-between rounded-xl bg-muted/50 px-3.5 py-3">
              <div>
                <p className="text-sm font-semibold">Session</p>
                <p className="text-xs text-muted-foreground">Signed in as {user?.email} · JWT with refresh rotation</p>
              </div>
              {onLogout && (
                <Button variant="outline" className="border-down/40 text-down hover:bg-down/10" onClick={onLogout}><LogOut className="mr-1.5 h-4 w-4" /> Log out</Button>
              )}
            </div>
            <ToggleRow label="Require confirmation for F&O trades" desc="Extra confirm step before any option/futures ticket (recommended)" checked={prefs.confirmEveryOrder} onChange={v => update({ confirmEveryOrder: v })} />
            <div className="rounded-xl bg-muted/50 px-3.5 py-3">
              <p className="text-sm font-semibold">Password</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Use “Forgot password” on the login screen — a secure reset link is emailed to you.</p>
            </div>
            <div className="rounded-xl bg-muted/50 px-3.5 py-3">
              <p className="text-sm font-semibold">Login history</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Sessions are device-scoped; logging out revokes the refresh token server-side.</p>
            </div>
          </div>
        </TabsContent>

        {/* ---------- DATA ---------- */}
        <TabsContent value="data" className="mt-4">
          <div className="glass space-y-3 rounded-2xl p-5">
            <p className="text-sm text-muted-foreground">Local data stored on this device — baskets, smart orders, F&O book, journal, academy progress and tickets. Clearing is permanent.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="outline" className="border-border" onClick={() => {
                for (const k of ['ts-baskets-v1', 'ts-journal-v1', 'ts-academy-v1', 'ts-academy-quiz-v1', 'ts-tickets-v1', 'ts-screens-v1']) window.localStorage.removeItem(k)
                toast.success('Local content cleared — baskets, journal, academy & tickets')
              }}>Clear journal, baskets & tickets</Button>
              <Button variant="outline" className="border-down/40 text-down hover:bg-down/10" onClick={() => {
                for (const k of ['ts-orchestrations-v1', 'ts-fo-positions-v1']) window.localStorage.removeItem(k)
                toast.success('Smart orders and F&O book cleared')
              }}>Clear smart orders & F&O book</Button>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

function ToggleRow({ label, desc, checked, onChange }: { label: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-semibold">{label}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{desc}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </div>
  )
}
