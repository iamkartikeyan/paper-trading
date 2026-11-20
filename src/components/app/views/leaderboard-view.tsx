'use client'

/** Leaderboard — ranked by REAL return % (weekly / monthly / all-time). */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { api } from '@/lib/api'
import { PnlText, SkeletonBox, EmptyState } from '../atoms'
import { formatCompactINR, formatINR } from '@/lib/format'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Trophy, Crown, Medal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

const PERIODS = [
  { key: 'weekly', label: 'This week' },
  { key: 'monthly', label: 'This month' },
  { key: 'all', label: 'All-time' },
] as const

export function LeaderboardView() {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['key']>('all')
  const me = useAuthStore(s => s.user)

  const { data, isLoading } = useQuery({
    queryKey: ['leaderboard', period],
    queryFn: () => api<any>(`/api/leaderboard?period=${period}`),
    refetchInterval: 60000,
  })

  const rows = data?.leaderboard ?? []
  const myRank = data?.myRank ?? null

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-xl font-bold sm:text-2xl">Leaderboard</h1>
          <p className="text-xs text-muted-foreground">Ranked by real computed returns — only portfolio snapshots and live valuations, nothing else</p>
        </div>
        <div className="flex gap-1 rounded-xl border border-border bg-muted/60 p-1">
          {PERIODS.map(p => (
            <button
              key={p.key}
              onClick={() => setPeriod(p.key)}
              className={cn('rounded-lg px-3 py-1.5 text-xs font-medium transition-colors', period === p.key ? 'bg-primary/25 text-primary' : 'text-muted-foreground hover:text-foreground')}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {myRank && (
        <div className="flex items-center justify-between rounded-2xl border border-primary/30 bg-gradient-to-r from-primary/10 to-transparent px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="num text-lg font-bold text-primary">#{myRank.rank}</span>
            <div>
              <p className="text-sm font-semibold">{myRank.name} (you)</p>
              <p className="text-[11px] text-muted-foreground">{formatCompactINR(myRank.totalValue)} · {myRank.trades} trades</p>
            </div>
          </div>
          <PnlText value={myRank.returnPct} format="pct" className="text-lg font-bold" />
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2">{[1, 2, 3, 4, 5].map(i => <SkeletonBox key={i} className="h-14 w-full" />)}</div>
      ) : rows.length === 0 ? (
        <EmptyState icon="chart" title="No ranked traders yet" body="Returns need at least one real snapshot at the start of the period — place a trade and check back." />
      ) : (
        <div className="glass divide-y divide-white/[0.04] overflow-hidden rounded-2xl">
          {rows.map((r: any, i: number) => (
            <motion.div
              key={r.userId}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.04 }}
              className={cn('flex items-center gap-3 px-4 py-3', r.userId === me?.id && 'bg-primary/[0.07]')}
            >
              <span className="num w-8 shrink-0 text-center text-sm font-bold text-muted-foreground">
                {i === 0 ? <Crown className="mx-auto h-4 w-4 text-amber-300" /> : i === 1 ? <Medal className="mx-auto h-4 w-4 text-slate-300" /> : i === 2 ? <Medal className="mx-auto h-4 w-4 text-amber-600" /> : r.rank}
              </span>
              <Avatar className="h-8 w-8">
                <AvatarFallback className="bg-white/8 text-xs">{r.name?.slice(0, 1).toUpperCase()}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{r.name}{r.userId === me?.id && <span className="ml-1.5 text-[10px] text-primary">(you)</span>}</p>
                <p className="text-[11px] text-muted-foreground">{formatCompactINR(r.totalValue)} portfolio · {r.trades} trades</p>
              </div>
              <div className="text-right">
                <PnlText value={r.returnPct} format="pct" className="text-sm font-bold" />
                <p className="num text-[10px] text-muted-foreground">from ₹{formatINR(r.startValue, { decimals: 0 })}</p>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-muted-foreground">
        <Trophy className="h-3 w-3 text-amber-300" />
        Weekly/monthly ranks need period-start snapshots; all-time ranks are anchored to each trader&apos;s ₹10,00,000 starting capital.
      </p>
    </div>
  )
}
