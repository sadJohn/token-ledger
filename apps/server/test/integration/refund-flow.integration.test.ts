import { randomUUID } from 'node:crypto'
import { ErrorCode } from '@repo/shared'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../../src/common/exceptions/business.exception.js'
import { ConfigService } from '../../src/config/config.service.js'
import type { OrderNoService } from '../../src/modules/order-no/order-no.service.js'
import type { AlipayService } from '../../src/modules/payments/alipay.service.js'
import { RedisService } from '../../src/modules/redis/redis.service.js'
import { RedisLockService } from '../../src/modules/redis/redis-lock.service.js'
import { RefundsRepository } from '../../src/modules/refunds/refunds.repository.js'
import { RefundsService } from '../../src/modules/refunds/refunds.service.js'
import {
  cleanup,
  countLedger,
  countRefundRecords,
  createInitPayment,
  createOrder,
  createProduct,
  createRefundRecord,
  createUser,
  type ProductRow,
  readOrderStatus,
  readSubscriptionExpiresAt,
  readWalletBalance,
  seedWalletBalance,
  sumLedger,
} from './fixtures.js'

// 真实依赖：Postgres（行锁 + 唯一索引）、Redis（分布式锁）；渠道用替身模拟成功
const config = new ConfigService()
const redisService = new RedisService(config)
const lockService = new RedisLockService(redisService)
const repository = new RefundsRepository()

const refundTrade = vi.fn(async () => ({ code: '10000', msg: 'Success' }))
const queryRefund = vi.fn(async () => ({ code: '10000', refundStatus: 'REFUND_SUCCESS' }))
const alipay = { refundTrade, queryRefund } as unknown as AlipayService
const orderNoService = {
  next: vi.fn(async () => `RF-IT-${randomUUID()}`),
} as unknown as OrderNoService

const refunds = new RefundsService(repository, alipay, orderNoService, lockService)

const scope: { userId?: string; productId?: string; orderNos: string[] } = { orderNos: [] }

beforeEach(() => {
  refundTrade.mockClear()
  queryRefund.mockClear()
})

afterEach(async () => {
  await cleanup(scope)
  scope.userId = undefined
  scope.productId = undefined
  scope.orderNos = []
})

afterAll(async () => {
  await redisService.onModuleDestroy()
})

interface RefundScenario {
  userId: string
  orderNo: string
  outTradeNo: string
}

/** 每个用例独立用户 / 商品 / 订单 / 钱包，避免并发用例之间共享行锁；outTradeNo 与 orderNo 不同。 */
async function createScenario(
  options: {
    productOverrides?: Partial<ProductRow>
    orderAmountCents?: number
    balance?: number
    subscriptionExpiresAt?: Date
  } = {},
): Promise<RefundScenario> {
  const userId = await createUser('it-refund')
  const product = await createProduct(options.productOverrides)
  const orderNo = `TL-IT-${randomUUID()}`
  const outTradeNo = `OUT-IT-${randomUUID()}`
  const amountCents = options.orderAmountCents ?? product.priceCents
  await createOrder({
    userId,
    productId: product.id,
    orderNo,
    amountCents,
    status: 'PAID',
  })
  await createInitPayment(orderNo, amountCents, { outTradeNo, status: 'SUCCESS' })
  await seedWalletBalance(userId, options.balance ?? 0, {
    subscriptionExpiresAt: options.subscriptionExpiresAt,
  })

  scope.userId = userId
  scope.productId = product.id
  scope.orderNos.push(orderNo)

  return { userId, orderNo, outTradeNo }
}

describe('退款链路', () => {
  it('同一订单并发两笔 400 分退款只成功一笔，账本仅一条 REFUND_DEDUCT', async () => {
    const { userId, orderNo, outTradeNo } = await createScenario({
      productOverrides: { priceCents: 400, pointsAmount: 400 },
      balance: 1000,
    })

    const results = await Promise.allSettled([
      refunds.refund({
        orderNo,
        refundAmountCents: 400,
        reason: '并发退款 A',
        idempotencyKey: `idem-a-${randomUUID()}`,
      }),
      refunds.refund({
        orderNo,
        refundAmountCents: 400,
        reason: '并发退款 B',
        idempotencyKey: `idem-b-${randomUUID()}`,
      }),
    ])

    const fulfilled = results.filter((item) => item.status === 'fulfilled')
    const rejected = results.filter(
      (item): item is PromiseRejectedResult => item.status === 'rejected',
    )
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)

    const reason = rejected[0]?.reason as unknown
    expect(reason).toBeInstanceOf(BusinessException)
    expect([ErrorCode.RefundStatusInvalid, ErrorCode.RefundExceedsRefundable]).toContain(
      (reason as BusinessException).code,
    )

    expect(refundTrade).toHaveBeenCalledTimes(1)
    expect(refundTrade).toHaveBeenCalledWith(expect.objectContaining({ outTradeNo }))
    expect(await countLedger(userId, 'REFUND_DEDUCT')).toBe(1)
    expect(await readWalletBalance(userId)).toBe(600)
    expect(await sumLedger(userId)).toBe(600)
  })

  it('同一 idempotencyKey 重复提交只产生 1 条退款单并复用首次结果', async () => {
    const { userId, orderNo } = await createScenario({
      productOverrides: { priceCents: 400, pointsAmount: 400 },
      balance: 1000,
    })
    const input = {
      orderNo,
      refundAmountCents: 400,
      reason: '重复提交',
      idempotencyKey: `idem-dup-${randomUUID()}`,
    }

    const first = await refunds.refund(input)
    const second = await refunds.refund(input)

    expect(second.refundNo).toBe(first.refundNo)
    expect(second.status).toBe('SUCCESS')
    expect(refundTrade).toHaveBeenCalledTimes(1)
    expect(await countRefundRecords(orderNo)).toBe(1)
    expect(await countLedger(userId, 'REFUND_DEDUCT')).toBe(1)
    expect(await readWalletBalance(userId)).toBe(600)
  })

  it('订阅订单退 1500/3000 后会员到期时间恰好回退 15 天', async () => {
    const expiresAt = new Date(Date.now() + 30 * 86_400_000)
    const { userId, orderNo } = await createScenario({
      productOverrides: {
        type: 'SUBSCRIPTION',
        priceCents: 3000,
        pointsAmount: 0,
        durationDays: 30,
      },
      orderAmountCents: 3000,
      balance: 0,
      subscriptionExpiresAt: expiresAt,
    })

    const result = await refunds.refund({
      orderNo,
      refundAmountCents: 1500,
      reason: '订阅退一半',
      idempotencyKey: `idem-sub-${randomUUID()}`,
    })

    expect(result.deductedPoints).toBe(0)
    expect(result.status).toBe('SUCCESS')
    const after = await readSubscriptionExpiresAt(userId)
    expect(after).not.toBeNull()
    expect(after?.getTime()).toBe(expiresAt.getTime() - 15 * 86_400_000)
    expect(await countLedger(userId, 'REFUND_DEDUCT')).toBe(0)
  })

  it('订单存在 PROCESSING 退款单时拒绝新退款（数据层并发兜底）', async () => {
    const { userId, orderNo } = await createScenario({
      productOverrides: { priceCents: 400, pointsAmount: 400 },
      balance: 1000,
    })
    await createRefundRecord(orderNo, { status: 'PROCESSING' })

    const error = await refunds
      .refund({
        orderNo,
        refundAmountCents: 400,
        reason: '锁过期后的并发退款',
        idempotencyKey: `idem-processing-${randomUUID()}`,
      })
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.RefundStatusInvalid)
    expect(refundTrade).not.toHaveBeenCalled()
    expect(await readWalletBalance(userId)).toBe(1000)
    expect(await countLedger(userId, 'REFUND_DEDUCT')).toBe(0)
  })

  it('已 SUCCESS 的退款单再次确认或回滚都抛 REFUND_STATUS_INVALID', async () => {
    const { orderNo } = await createScenario({
      productOverrides: { priceCents: 400, pointsAmount: 400 },
      balance: 1000,
    })
    const refundNo = await createRefundRecord(orderNo, { status: 'PROCESSING' })
    await repository.finishRefund({ refundNo })

    const finishError = await repository
      .finishRefund({ refundNo })
      .catch((caught: unknown) => caught)
    expect(finishError).toBeInstanceOf(BusinessException)
    expect((finishError as BusinessException).code).toBe(ErrorCode.RefundStatusInvalid)

    const rollbackError = await repository
      .failAndRollback(refundNo)
      .catch((caught: unknown) => caught)
    expect(rollbackError).toBeInstanceOf(BusinessException)
    expect((rollbackError as BusinessException).code).toBe(ErrorCode.RefundStatusInvalid)
  })

  it('余额 100 时退 400 分被拒且订单状态不变', async () => {
    const { userId, orderNo } = await createScenario({
      productOverrides: { priceCents: 400, pointsAmount: 400 },
      balance: 100,
    })

    const error = await refunds
      .refund({
        orderNo,
        refundAmountCents: 400,
        reason: '余额不足',
        idempotencyKey: `idem-low-${randomUUID()}`,
      })
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.InsufficientBalance)
    expect(refundTrade).not.toHaveBeenCalled()
    expect(await readOrderStatus(orderNo)).toBe('PAID')
    expect(await readWalletBalance(userId)).toBe(100)
    expect(await countRefundRecords(orderNo)).toBe(0)
  })
})
