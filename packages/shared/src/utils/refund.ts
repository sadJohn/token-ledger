import Big from 'big.js'
import type { ProductType } from '../schemas/product.js'

const MS_PER_DAY = 86_400_000

export type RefundableAmountInput = {
  productType: ProductType
  amountCents: number
  refundedAmountCents: number
  durationDays: number
  expiresAt: Date | null
  now: Date
}

/**
 * 计算可退额度（分）。
 * 点卡按订单金额减去已退金额；订阅按「未使用天数」向上取整后与总天数做比例，最后封顶到剩余额度。
 * 所有比例运算用 big.js 并向下取整，避免浮点误差（见 Global Constraints）。
 */
export function calcRefundableAmountCents(input: RefundableAmountInput): number {
  const remainingCap = Math.max(0, input.amountCents - input.refundedAmountCents)
  if (input.productType === 'POINT_PACK') return remainingCap
  if (input.durationDays <= 0 || input.expiresAt === null) return 0

  const remainingDays = Math.ceil((input.expiresAt.getTime() - input.now.getTime()) / MS_PER_DAY)
  const usableDays = Math.min(Math.max(remainingDays, 0), input.durationDays)
  const proportionalCents = new Big(usableDays)
    .times(input.amountCents)
    .div(input.durationDays)
    .round(0, Big.roundDown)
    .toNumber()

  return Math.min(Math.max(proportionalCents - input.refundedAmountCents, 0), remainingCap)
}

export type PointsDeductInput = {
  refundAmountCents: number
  amountCents: number
  pointsAmount: number
}

/** 按退款金额占订单金额的比例折算应扣回的积分，向下取整。 */
export function calcPointsToDeduct(input: PointsDeductInput): number {
  if (input.amountCents <= 0) return 0
  return new Big(input.refundAmountCents)
    .times(input.pointsAmount)
    .div(input.amountCents)
    .round(0, Big.roundDown)
    .toNumber()
}

export type RollbackDaysInput = {
  refundAmountCents: number
  amountCents: number
  durationDays: number
}

/** 按退款比例折算需回退的订阅天数，向下取整。 */
export function calcRollbackDays(input: RollbackDaysInput): number {
  if (input.amountCents <= 0) return 0
  return new Big(input.refundAmountCents)
    .times(input.durationDays)
    .div(input.amountCents)
    .round(0, Big.roundDown)
    .toNumber()
}
