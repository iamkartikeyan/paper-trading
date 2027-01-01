export type QuickOrderSide = 'BUY' | 'SELL'

export interface QuickOrderDetail {
  symbol?: string
  side?: QuickOrderSide
}

/** Open the floating Buy/Sell order ticket modal from anywhere in the app. */
export function openQuickOrder(symbol?: string, side: QuickOrderSide = 'BUY') {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent<QuickOrderDetail>('tradesim:open-order', {
      detail: { symbol, side },
    })
  )
}
