'use client'

/** Admin — system health (provider, engine, WS), users monitoring, manual backfill. */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { SkeletonBox } from '../atoms'
import { formatCompactINR, formatINR, timeAgo } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'
import { ShieldCheck, Activity, Database, Users, RefreshCw, Zap, Wifi, WifiOff } from 'lucide-react'
import { cn } from '@/lib/utils'

export function AdminView() {
  const qc = useQueryClient()
  const [backfillSymbol, setBackfillSymbol] = useState('')
  const [busy, setBusy] = useState(false)
  const connection = useLiveStore(s => s.connection)
  const quality = useLiveStore(s => s.quality)

  const { data: health, isLoading } = useQuery({
    queryKey: ['admin-health'],
    queryFn: () => api<any>('/api/admin/health'),
    refetchInterval: 15000,
  })

  const { data: usersData } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api<any>('/api/admin/users'),
    refetchInterval: 30000,
  })

  const triggerBackfill = async () => {
    setBusy(true)
    try {
      const res = await api<any>('/api/admin/backfill', {
        method: 'POST',
        body: JSON.stringify(backfillSymbol ? { symbol: backfillSymbol.toUpperCase() } : {}),
      })
      toast.success(`Backfill complete: ${res.candles ?? 0} candles (${res.symbol ?? 'all symbols'})`)
      qc.invalidateQueries({ queryKey: ['admin-health'] })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const engine = health?.engine
  const qualityLabel = quality ?? engine?.quality ?? '—'

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="flex items-center gap-2 font-[family-name:var(--font-display)] text-xl font-bold sm:text-2xl">
          <ShieldCheck className="h-6 w-6 text-amber-300" /> Admin — system health
        </h1>
        <p className="text-xs text-muted-foreground">Provider connection · rate-limit headroom · WebSocket clients · data volumes · manual backfill</p>
      </div>

      {isLoading && !health ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[1, 2, 3, 4].map(i => <SkeletonBox key={i} className="h-28 w-full" />)}</div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* provider status */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="glass glass-hover rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Market data</p>
              {qualityLabel === 'LIVE' ? <Wifi className="h-4 w-4 text-up" /> : <WifiOff className="h-4 w-4 text-amber-400" />}
            </div>
            <p className={cn('mt-2 text-lg font-bold', qualityLabel === 'LIVE' ? 'text-up' : qualityLabel === 'STALE' ? 'text-amber-300' : 'text-down')}>{qualityLabel}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              provider: {engine?.provider ?? '—'} · {engine ? `${engine.tickCount} ticks · last ${timeAgo(engine.lastTickAt)}` : 'engine unreachable'}
            </p>
          </motion.div>

          {/* engine */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="glass glass-hover rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Trading engine</p>
              <Activity className="h-4 w-4 text-primary" />
            </div>
            <p className="num mt-2 text-lg font-bold">{connection === 'CONNECTED' ? 'online' : 'degraded'}</p>
            <p className="num mt-1 text-[11px] text-muted-foreground">
              uptime {Math.floor((engine?.uptimeSec ?? 0) / 60)}m · poll {((engine?.pollIntervalMs ?? 0) / 1000).toFixed(0)}s · {engine?.consecutiveFailures ?? 0} fails
            </p>
          </motion.div>

          {/* websocket */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="glass glass-hover rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">WebSocket clients</p>
              <Zap className="h-4 w-4 text-amber-300" />
            </div>
            <p className="num mt-2 text-lg font-bold">{engine?.wsClients ?? 0}</p>
            <p className="num mt-1 text-[11px] text-muted-foreground">{engine?.activeSymbols ?? 0} active symbols · {health?.market?.phase ?? ''} · IST {health?.market?.istTime ?? ''}</p>
          </motion.div>

          {/* rate limit */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="glass glass-hover rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Provider requests</p>
              <RefreshCw className="h-4 w-4 text-sky-300" />
            </div>
            <p className="num mt-2 text-lg font-bold">{engine?.tickCount ?? 0}</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/8">
              <div
                className={cn('h-full rounded-full transition-all', (engine?.tickCount ?? 0) > 2000 ? 'bg-down' : (engine?.tickCount ?? 0) > 1200 ? 'bg-amber-400' : 'bg-up')}
                style={{ width: `${Math.min(100, ((engine?.tickCount ?? 0) / 3000) * 100)}%` }}
              />
            </div>
            <p className="mt-1 text-[10px] text-muted-foreground">hourly budget gauge (batched polling)</p>
          </motion.div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_340px]">
        {/* users */}
        <div className="glass overflow-hidden rounded-2xl">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3">
            <Users className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">Users & portfolios</h2>
            <span className="ml-auto text-[11px] text-muted-foreground">{usersData?.counts?.orders ?? 0} orders · {usersData?.counts?.trades ?? 0} trades · {usersData?.counts?.openOrders ?? 0} open</span>
          </div>
          <div className="nice-scroll max-h-[420px] overflow-y-auto">
            {(usersData?.users ?? []).map((u: any) => (
              <div key={u.id} className="flex items-center justify-between gap-3 border-b border-white/[0.04] px-4 py-2.5 text-xs last:border-0">
                <div className="min-w-0">
                  <p className="truncate font-semibold">
                    {u.name} {u.role === 'ADMIN' && <span className="ml-1 rounded bg-amber-400/15 px-1.5 py-0.5 text-[9px] text-amber-300">ADMIN</span>}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">{u.email} · joined {timeAgo(u.createdAt)}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="num font-semibold">{formatCompactINR(Number(u.portfolios?.[0]?.cashBalance ?? 0))}</p>
                  <p className="text-[10px] text-muted-foreground">cash{u.isVerified ? '' : ' · unverified'}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* data volumes + backfill */}
        <div className="space-y-4">
          <div className="glass rounded-2xl p-4">
            <div className="mb-3 flex items-center gap-2">
              <Database className="h-4 w-4 text-sky-300" />
              <h2 className="text-sm font-semibold">Data volumes</h2>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              {[
                ['Users', health?.db?.users], ['Portfolios', health?.db?.portfolios], ['Orders', health?.db?.orders],
                ['Trades', health?.db?.trades], ['OHLCV rows', health?.db?.ohlcv], ['Snapshots', health?.db?.snapshots],
                ['Watchlists', health?.db?.watchlists], ['News cached', health?.db?.newsItems],
              ].map(([label, value]) => (
                <div key={label as string} className="rounded-lg border border-border bg-muted/40 px-2.5 py-2">
                  <p className="text-[10px] text-muted-foreground">{label}</p>
                  <p className="num mt-0.5 font-semibold">{(value ?? 0).toLocaleString('en-IN')}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[10px] text-muted-foreground">cache: {health?.cache?.type ?? 'memory'}</p>
          </div>

          <div className="glass rounded-2xl p-4">
            <h2 className="mb-1 text-sm font-semibold">Historical backfill</h2>
            <p className="mb-3 text-[11px] text-muted-foreground">Fetch 1 year of real daily candles into the OHLCV store (idempotent). Nightly job runs at 16:05 IST.</p>
            <div className="flex gap-2">
              <Input value={backfillSymbol} onChange={e => setBackfillSymbol(e.target.value)} placeholder="Symbol (blank = all tracked)" className="h-9 border-border bg-muted text-xs" />
              <Button onClick={triggerBackfill} disabled={busy} size="sm" className="gradient-primary shrink-0 text-foreground">
                {busy ? 'Running…' : 'Backfill'}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
