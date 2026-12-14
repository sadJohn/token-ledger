import { describe, expect, it } from 'vitest'
import { isPayable, orderStatusMessageKey } from '@/features/orders/order-status'

describe('order-status', () => {
  it('只有 PENDING 可支付', () => {
    expect(isPayable('PENDING')).toBe(true)
    for (const status of ['PAYING', 'PAID', 'CLOSED', 'REFUNDED', 'PARTIALLY_REFUNDED'] as const) {
      expect(isPayable(status)).toBe(false)
    }
  })
  it('状态映射到 i18n Key', () => {
    expect(orderStatusMessageKey('PAID')).toBe('order.status.PAID')
  })
})
