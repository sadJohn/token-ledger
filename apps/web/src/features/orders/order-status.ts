import type { OrderStatus } from '@repo/shared'

/** 仅待支付订单允许发起支付，其他状态一律视为不可支付。 */
export function isPayable(status: OrderStatus): boolean {
  return status === 'PENDING'
}

export function orderStatusMessageKey(status: OrderStatus): `order.status.${OrderStatus}` {
  return `order.status.${status}`
}
