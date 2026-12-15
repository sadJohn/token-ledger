import { describe, expect, it } from 'vitest'
import { planRefund } from '../src/modules/refunds/refunds.repository.js'

describe('planRefund', () => {
  it('点卡部分退款按比例扣积分', () => {
    const plan = planRefund({
      productType: 'POINT_PACK',
      amountCents: 1000,
      refundedAmountCents: 0,
      pointsAmount: 1000,
      balance: 1000,
      durationDays: 0,
      expiresAt: null,
      refundAmountCents: 400,
      now: new Date(),
    })
    expect(plan).toEqual({ ok: true, deductedPoints: 400, rollbackDays: 0 })
  })
  it('超过可退额度直接拒绝', () => {
    const plan = planRefund({
      productType: 'POINT_PACK',
      amountCents: 1000,
      refundedAmountCents: 800,
      pointsAmount: 1000,
      balance: 1000,
      durationDays: 0,
      expiresAt: null,
      refundAmountCents: 300,
      now: new Date(),
    })
    expect(plan.ok).toBe(false)
  })
  it('余额不足以扣回时拒绝退款', () => {
    const plan = planRefund({
      productType: 'POINT_PACK',
      amountCents: 1000,
      refundedAmountCents: 0,
      pointsAmount: 1000,
      balance: 100,
      durationDays: 0,
      expiresAt: null,
      refundAmountCents: 400,
      now: new Date(),
    })
    expect(plan.ok).toBe(false)
  })
  it('订阅按比例回退天数', () => {
    const plan = planRefund({
      productType: 'SUBSCRIPTION',
      amountCents: 3000,
      refundedAmountCents: 0,
      pointsAmount: 0,
      balance: 0,
      durationDays: 30,
      expiresAt: new Date(Date.now() + 20 * 86_400_000),
      refundAmountCents: 1500,
      now: new Date(),
    })
    expect(plan).toEqual({ ok: true, deductedPoints: 0, rollbackDays: 15 })
  })
})
