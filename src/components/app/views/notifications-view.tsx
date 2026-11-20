'use client'

/** Notification center — fills, order updates, alerts, system messages (live). */
import { useLiveStore } from '@/stores/live-store'
import { navigate } from '@/lib/hash-router'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import { BellRing, CheckCheck, ArrowRightLeft, Trophy, Bell, Info, Trash2 } from 'lucide-react'

export function NotificationsView() {
  const notifications = useLiveStore(s => s.notifications)
  const orderUpdates = useLiveStore(s => s.orderUpdates)
  const alertTriggers = useLiveStore(s => s.alertTriggers)
  const tradeToasts = useLiveStore(s => s.tradeToasts)
  const dismiss = useLiveStore(s => s.dismissNotification)

  const all = [
    ...alertTriggers.map(a => ({ id: `a-${a.id}`, ts: a.at, icon: Bell, tone: 'amber', title: `Price alert: ${a.symbol}`, body: `${a.condition === 'ABOVE' ? 'Crossed above' : 'Fell below'} ₹${a.price} · LTP ₹${Number(a.ltp).toFixed(2)}` })),
    ...tradeToasts.map(t => ({ id: `t-${t.id}-${t.at}`, ts: t.at, icon: ArrowRightLeft, tone: t.side === 'BUY' ? 'up' : 'down', title: `${t.side} ${t.quantity} ${t.symbol.replace('.NS', '')} filled`, body: `Executed at ₹${Number(t.price).toFixed(2)}` })),
    ...orderUpdates.slice(0, 20).map(o => ({ id: `o-${o.id}-${o.at}`, ts: o.at, icon: ArrowRightLeft, tone: 'muted', title: `Order ${o.status.toLowerCase()}`, body: `${o.side} ${o.quantity} ${o.symbol.replace('.NS', '')}${o.avgFillPrice ? ` @ ₹${Number(o.avgFillPrice).toFixed(2)}` : ''}` })),
    ...notifications.map(n => ({ id: n.id, ts: n.ts ?? Date.now(), icon: n.type === 'error' ? Info : Trophy, tone: n.type === 'success' ? 'up' : n.type === 'error' ? 'down' : 'muted', title: n.title, body: n.body })),
  ].sort((a, b) => b.ts - a.ts)

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">Notifications</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Fills, order updates and price alerts — streamed live over the socket</p>
        </div>
        <Button variant="outline" size="sm" className="gap-1.5" onClick={() => all.forEach(n => dismiss(n.id.replace(/^a-|^t-|^o-/, '')))}>
          <CheckCheck className="h-3.5 w-3.5" /> Mark read
        </Button>
      </div>

      {all.length === 0 ? (
        <Card><CardContent className="p-10 text-center">
          <BellRing className="mx-auto h-10 w-10 text-muted-foreground/60" />
          <p className="mt-4 font-semibold">You&apos;re all caught up</p>
          <p className="mt-1 text-sm text-muted-foreground">Trade or set an alert and every update will land here in real time.</p>
          <div className="mt-5 flex justify-center gap-2.5">
            <Button size="sm" className="gradient-primary font-bold text-white" onClick={() => navigate('/markets')}>Explore markets</Button>
            <Button size="sm" variant="outline" onClick={() => navigate('/alerts')}>Create alert</Button>
          </div>
        </CardContent></Card>
      ) : (
        <div className="space-y-2.5">
          {all.map(n => (
            <div key={n.id} className={cn('glass flex items-start gap-3.5 rounded-xl p-4')}>
              <span className={cn('mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                n.tone === 'up' ? 'bg-up/12 text-up' : n.tone === 'down' ? 'bg-down/12 text-down' : n.tone === 'amber' ? 'bg-amber-500/12 text-amber-accent' : 'bg-muted text-muted-foreground')}>
                <n.icon className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{n.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{n.body}</p>
                <p className="mt-1 text-[10px] text-muted-foreground/70">{timeAgo(n.ts)}</p>
              </div>
              <button onClick={() => dismiss(n.id.replace(/^a-|^t-|^o-/, ''))} className="text-muted-foreground/50 transition-colors hover:text-down" aria-label="Dismiss">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <p className="text-center text-xs text-muted-foreground">
        Order fills and portfolio updates are pushed by the trading engine the moment they happen — no refresh needed.
      </p>
    </div>
  )
}
