/**
 * Alerts worker — checks live ticks against untriggered price alerts.
 * Fires in-app NOTIFICATION + ALERT_TRIGGERED over the user room and an
 * optional email via the transport abstraction.
 */
import type { Server } from 'socket.io'
import { WS_EVENTS, type QuoteTick, type AlertTriggeredPayload, type NotificationPayload } from '@shared/socket-events'
import { sendMail } from '@shared/auth-core'
import { repoDb } from '@server/execution-repository'
import { state } from './state'

let io: Server | null = null

export function bindAlertsWorker(io_: Server): void {
  io = io_
}

export async function runAlertsWorker(ticks: QuoteTick[]): Promise<void> {
  if (ticks.length === 0) return
  const symbols = ticks.map(t => t.symbol)
  const alerts = await repoDb.priceAlert.findMany({
    where: { symbol: { in: symbols }, isTriggered: false },
    include: { user: true },
    take: 200,
  })
  if (alerts.length === 0) return
  const tickMap = new Map(ticks.map(t => [t.symbol, t]))

  for (const alert of alerts) {
    const tick = tickMap.get(alert.symbol)
    if (!tick) continue
    const target = Number(alert.price)
    const hit = alert.condition === 'ABOVE' ? tick.ltp >= target : tick.ltp <= target
    if (!hit) continue
    const triggeredAt = new Date()
    try {
      await repoDb.priceAlert.update({
        where: { id: alert.id },
        data: { isTriggered: true, triggeredAt, ltpAtTrigger: tick.ltp },
      })
    } catch {
      continue // likely already triggered by a parallel tick
    }
    const payload: AlertTriggeredPayload = {
      alert: {
        id: alert.id,
        symbol: alert.symbol,
        condition: alert.condition as 'ABOVE' | 'BELOW',
        price: alert.price.toString(),
        ltpAtTrigger: String(tick.ltp),
        triggeredAt: triggeredAt.toISOString(),
      },
    }
    const notification: NotificationPayload = {
      id: `alert-${alert.id}`,
      type: 'info',
      title: `${alert.symbol} ${alert.condition === 'ABOVE' ? 'crossed above' : 'fell below'} ₹${alert.price}`,
      body: `Live price ₹${tick.ltp.toFixed(2)} · alert triggered`,
      ts: Date.now(),
    }
    io?.to(`user:${alert.userId}`).emit(WS_EVENTS.ALERT_TRIGGERED, payload)
    io?.to(`user:${alert.userId}`).emit(WS_EVENTS.NOTIFICATION, notification)
    console.log(`[alerts] ${alert.symbol} ${alert.condition} ₹${alert.price} triggered at ${tick.ltp} for user ${alert.userId}`)
    sendMail({
      to: alert.user.email,
      subject: `TradeSim Pro alert: ${alert.symbol} ${alert.condition === 'ABOVE' ? 'above' : 'below'} ₹${alert.price}`,
      body: `Your price alert triggered.\n\n${alert.symbol} is now trading at ₹${tick.ltp.toFixed(2)} (${alert.condition} ₹${alert.price}).\n\n— TradeSim Pro`,
    }).catch(() => {})
  }
}
