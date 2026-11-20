'use client'

/** Bridge: engine socket events → sonner toasts (order fills, queued, alerts). */
import { useEffect } from 'react'
import { toast } from 'sonner'
import { useLiveStore } from '@/stores/live-store'
import { prettySymbol } from '@/lib/format'
import { useQueryClient } from '@tanstack/react-query'

export function TradeToastBridge() {
  const tradeToasts = useLiveStore(s => s.tradeToasts)
  const orderUpdates = useLiveStore(s => s.orderUpdates)
  const alertTriggers = useLiveStore(s => s.alertTriggers)
  const qc = useQueryClient()

  // newest trade toast
  const lastTrade = tradeToasts[0]
  useEffect(() => {
    if (!lastTrade) return
    toast.success(`${lastTrade.side} ${lastTrade.quantity} ${prettySymbol(lastTrade.symbol)} filled @ ₹${Number(lastTrade.price).toFixed(2)}`, {
      description: 'Executed at live market price · charges applied',
    })
    qc.invalidateQueries({ queryKey: ['orders'] })
    qc.invalidateQueries({ queryKey: ['holdings'] })
    qc.invalidateQueries({ queryKey: ['portfolio'] })
    qc.invalidateQueries({ queryKey: ['trades'] })
     
  }, [lastTrade?.id])

  // order status transitions (queued → open → partial → filled / expired)
  const lastOrder = orderUpdates[0]
  useEffect(() => {
    if (!lastOrder || lastOrder.status === 'FILLED') return // fills covered by the trade toast
    if (lastOrder.status === 'PARTIALLY_FILLED') {
      toast.info(`${prettySymbol(lastOrder.symbol)} order partially filled — ${lastOrder.filledQuantity}/${lastOrder.quantity} done`, {
        description: 'The matching engine keeps checking every live tick.',
      })
    } else if (lastOrder.status === 'EXPIRED') {
      toast.warning(`${prettySymbol(lastOrder.symbol)} DAY order expired at market close`, { description: 'Unfilled quantity was cancelled — NSE behavior.' })
    } else if (lastOrder.status === 'REJECTED') {
      toast.error(`${prettySymbol(lastOrder.symbol)} order rejected`)
    }
    qc.invalidateQueries({ queryKey: ['orders'] })
     
  }, [lastOrder?.id, lastOrder?.status])

  // alert triggers
  const lastAlert = alertTriggers[0]
  useEffect(() => {
    if (!lastAlert) return
    toast.info(`🔔 ${prettySymbol(lastAlert.symbol)} ${lastAlert.condition === 'ABOVE' ? 'crossed above' : 'fell below'} ₹${lastAlert.price}`, {
      description: `Live price ₹${Number(lastAlert.ltp).toFixed(2)}`,
      duration: 8000,
    })
     
  }, [lastAlert?.id])

  return null
}
