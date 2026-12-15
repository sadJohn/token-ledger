import type { OrderStatus } from '@repo/shared'

/** 仅待支付订单允许发起支付，其他状态一律视为不可支付。 */
export function isPayable(status: OrderStatus): boolean {
  return status === 'PENDING'
}

/** 终态订单不会再变化，支付结果页据此停止轮询。 */
export function isSettled(status: OrderStatus): boolean {
  return (
    status === 'PAID' ||
    status === 'CLOSED' ||
    status === 'REFUNDED' ||
    status === 'PARTIALLY_REFUNDED'
  )
}

export function orderStatusMessageKey(status: OrderStatus): `order.status.${OrderStatus}` {
  return `order.status.${status}`
}
