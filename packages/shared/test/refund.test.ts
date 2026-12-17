import { describe, expect, it } from 'vitest'
import {
  calcPointsToDeduct,
  calcRefundableAmountCents,
  calcRollbackDays,
} from '../src/utils/refund.js'

describe('calcRefundableAmountCents', () => {
  it('点卡按订单金额减去已退金额', () => {
    expect(
      calcRefundableAmountCents({
        productType: 'POINT_PACK',
        amountCents: 1000,
        refundedAmountCents: 300,
        durationDays: 0,
        expiresAt: null,
        now: new Date('2026-12-15T00:00:00Z'),
      }),
    ).toBe(700)
  })
  it('订阅按未使用天数向上取整比例，剩余 15/30 天可退一半', () => {
    const now = new Date('2026-12-15T00:00:00Z')
    const expiresAt = new Date('2026-12-30T00:00:00Z') // 剩余 15 天
    expect(
      calcRefundableAmountCents({
        productType: 'SUBSCRIPTION',
        amountCents: 3000,
        refundedAmountCents: 0,
        durationDays: 30,
        expiresAt,
        now,
      }),
    ).toBe(1500)
  })
  it('订阅已过期可退 0；已退金额会封顶', () => {
    const now = new Date('2026-12-15T00:00:00Z')
    expect(
      calcRefundableAmountCents({
        productType: 'SUBSCRIPTION',
        amountCents: 3000,
        refundedAmountCents: 0,
        durationDays: 30,
        expiresAt: new Date('2026-12-01T00:00:00Z'),
        now,
      }),
    ).toBe(0)
    expect(
      calcRefundableAmountCents({
        productType: 'POINT_PACK',
        amountCents: 1000,
        refundedAmountCents: 900,
        durationDays: 0,
        expiresAt: null,
        now,
      }),
    ).toBe(100)
  })
})

describe('calcPointsToDeduct', () => {
  it('按售价与积分配比折算并向下取整', () => {
    expect(
      calcPointsToDeduct({ refundAmountCents: 333, amountCents: 1000, pointsAmount: 1000 }),
    ).toBe(333)
  })
  it('订阅订单积分为 0 时不扣积分', () => {
    expect(
      calcPointsToDeduct({ refundAmountCents: 1500, amountCents: 3000, pointsAmount: 0 }),
    ).toBe(0)
  })
})

describe('calcRollbackDays', () => {
  it('按退款比例折算回退天数并向下取整', () => {
    expect(calcRollbackDays({ refundAmountCents: 1500, amountCents: 3000, durationDays: 30 })).toBe(
      15,
    )
    expect(calcRollbackDays({ refundAmountCents: 999, amountCents: 3000, durationDays: 30 })).toBe(
      9,
    )
  })
  it('退满全额回退全部天数', () => {
    expect(calcRollbackDays({ refundAmountCents: 3000, amountCents: 3000, durationDays: 30 })).toBe(
      30,
    )
  })
})
