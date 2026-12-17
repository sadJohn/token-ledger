import { ErrorCode, MessageKey } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import type { OrderEntity } from '../src/modules/orders/orders.repository.js'
import type { OrdersService } from '../src/modules/orders/orders.service.js'
import type {
  AlipayService,
  TradeCloseResult,
  TradeQueryResult,
} from '../src/modules/payments/alipay.service.js'
import type { PaymentsRepository } from '../src/modules/payments/payments.repository.js'
import { PaymentsService } from '../src/modules/payments/payments.service.js'
import type { PaymentGateway } from '../src/modules/realtime/payment.gateway.js'
import type { RedisLockService } from '../src/modules/redis/redis-lock.service.js'

const ORDER: OrderEntity = {
  id: '0192f4c2-0000-7000-8000-0000000000aa',
  orderNo: 'TL20261214000001',
  userId: 'u1',
  productId: '0192f4c2-0000-7000-8000-000000000001',
  amountCents: 1000,
  status: 'PENDING',
  expiredAt: new Date('2026-12-14T00:15:00.000Z'),
  paidAt: null,
  createdAt: new Date('2026-12-14T00:00:00.000Z'),
  updatedAt: new Date('2026-12-14T00:00:00.000Z'),
}

const PAYMENT_LOCK_KEY = `lock:payment:${ORDER.orderNo}`
const PAYMENT_LOCK_OPTIONS = { ttlMs: 30_000, attempts: 10, intervalMs: 200 }

function fakeLock(token: string | null = 'token') {
  const acquireWithRetry = vi.fn(async () => token)
  const release = vi.fn(async () => undefined)
  return {
    lock: { acquireWithRetry, release } as unknown as RedisLockService,
    acquireWithRetry,
    release,
  }
}

function fakeRepo(
  overrides: Partial<
    Record<
      | 'findByOrderNo'
      | 'findOutTradeNoByOrderNo'
      | 'findOrderNoByOutTradeNo'
      | 'applyPaidAndCredit'
      | 'closePendingOrder',
      unknown
    >
  > = {},
) {
  const findByOrderNo = vi.fn(async () => ORDER)
  const findOutTradeNoByOrderNo = vi.fn(async () => ORDER.orderNo as string | null)
  const findOrderNoByOutTradeNo = vi.fn(async () => ORDER.orderNo as string | null)
  const applyPaidAndCredit = vi.fn(async () => ({
    kind: 'credited',
    userId: 'u1',
    pointsGranted: 1000,
  }))
  const closePendingOrder = vi.fn(async () => ({ kind: 'closed' }))
  return {
    repository: {
      findByOrderNo,
      findOutTradeNoByOrderNo,
      findOrderNoByOutTradeNo,
      applyPaidAndCredit,
      closePendingOrder,
      ...overrides,
    } as unknown as PaymentsRepository,
    findByOrderNo,
    findOutTradeNoByOrderNo,
    findOrderNoByOutTradeNo,
    applyPaidAndCredit,
    closePendingOrder,
  }
}

function fakeAlipay(
  overrides: {
    query?: (orderNo: string) => Promise<TradeQueryResult>
    close?: (orderNo: string) => Promise<TradeCloseResult>
  } = {},
) {
  const queryTrade = vi.fn(
    overrides.query ??
      (async (): Promise<TradeQueryResult> => ({
        code: '10000',
        msg: 'Success',
        tradeStatus: 'WAIT_BUYER_PAY',
      })),
  )
  const closeTrade = vi.fn(
    overrides.close ?? (async (): Promise<TradeCloseResult> => ({ code: '10000', msg: 'Success' })),
  )
  return {
    alipay: { queryTrade, closeTrade, createPagePayUrl: vi.fn() } as unknown as AlipayService,
    queryTrade,
    closeTrade,
  }
}

function fakeGateway() {
  const emitPaymentSuccess = vi.fn()
  return { gateway: { emitPaymentSuccess } as unknown as PaymentGateway, emitPaymentSuccess }
}

/** confirmPaid / sync / close 不走下单链路，OrdersService 只作为构造占位。 */
function fakeOrders() {
  return { getOwnedOrder: vi.fn() } as unknown as OrdersService
}

function createService(
  repository: PaymentsRepository,
  alipay: AlipayService,
  gateway: PaymentGateway,
  lock: RedisLockService = fakeLock().lock,
) {
  return new PaymentsService(fakeOrders(), repository, alipay, gateway, lock)
}

describe('PaymentsService.confirmPaid', () => {
  it('首次入账后向用户房间推送支付成功', async () => {
    const { repository, applyPaidAndCredit } = fakeRepo()
    const { gateway, emitPaymentSuccess } = fakeGateway()
    const { alipay } = fakeAlipay()
    const service = createService(repository, alipay, gateway)

    const result = await service.confirmPaid({
      orderNo: ORDER.orderNo,
      outTradeNo: ORDER.orderNo,
      tradeNo: '2026121400001',
      totalAmountCents: 1000,
      rawNotifyPayload: { trade_status: 'TRADE_SUCCESS' },
    })

    expect(result).toEqual({ credited: true })
    expect(applyPaidAndCredit).toHaveBeenCalledWith({
      orderNo: ORDER.orderNo,
      outTradeNo: ORDER.orderNo,
      tradeNo: '2026121400001',
      totalAmountCents: 1000,
      rawNotifyPayload: { trade_status: 'TRADE_SUCCESS' },
    })
    expect(emitPaymentSuccess).toHaveBeenCalledWith('u1', ORDER.orderNo)
  })

  it('重复回调（already_paid）不重复推送', async () => {
    const { repository } = fakeRepo({
      applyPaidAndCredit: vi.fn(async () => ({ kind: 'already_paid', userId: 'u1' })),
    })
    const { gateway, emitPaymentSuccess } = fakeGateway()
    const { alipay } = fakeAlipay()
    const service = createService(repository, alipay, gateway)

    const result = await service.confirmPaid({
      orderNo: ORDER.orderNo,
      outTradeNo: ORDER.orderNo,
      tradeNo: '2026121400001',
      totalAmountCents: 1000,
      rawNotifyPayload: null,
    })

    expect(result).toEqual({ credited: false })
    expect(emitPaymentSuccess).not.toHaveBeenCalled()
  })

  it('入账前获取统一订单锁，入账后释放', async () => {
    const { repository, applyPaidAndCredit } = fakeRepo()
    const { gateway } = fakeGateway()
    const { alipay } = fakeAlipay()
    const { lock, acquireWithRetry, release } = fakeLock()
    const service = createService(repository, alipay, gateway, lock)

    await service.confirmPaid({
      orderNo: ORDER.orderNo,
      outTradeNo: ORDER.orderNo,
      tradeNo: '2026121400001',
      totalAmountCents: 1000,
      rawNotifyPayload: null,
    })

    expect(acquireWithRetry).toHaveBeenCalledWith(PAYMENT_LOCK_KEY, PAYMENT_LOCK_OPTIONS)
    expect(applyPaidAndCredit).toHaveBeenCalled()
    expect(release).toHaveBeenCalledWith(PAYMENT_LOCK_KEY, 'token')
  })

  it('抢锁失败时抛错且不入账、不释放', async () => {
    const { repository, applyPaidAndCredit } = fakeRepo()
    const { gateway } = fakeGateway()
    const { alipay } = fakeAlipay()
    const { lock, release } = fakeLock(null)
    const service = createService(repository, alipay, gateway, lock)

    await expect(
      service.confirmPaid({
        orderNo: ORDER.orderNo,
        tradeNo: '2026121400001',
        totalAmountCents: 1000,
        rawNotifyPayload: null,
      }),
    ).rejects.toThrow()

    expect(applyPaidAndCredit).not.toHaveBeenCalled()
    expect(release).not.toHaveBeenCalled()
  })

  it('入账事务抛错时仍释放锁', async () => {
    const { repository, applyPaidAndCredit } = fakeRepo()
    applyPaidAndCredit.mockRejectedValueOnce(
      new BusinessException(ErrorCode.PaymentStatusNotPayable, MessageKey.PaymentStatusNotPayable),
    )
    const { gateway } = fakeGateway()
    const { alipay } = fakeAlipay()
    const { lock, release } = fakeLock()
    const service = createService(repository, alipay, gateway, lock)

    await expect(
      service.confirmPaid({
        orderNo: ORDER.orderNo,
        tradeNo: '2026121400001',
        totalAmountCents: 1000,
        rawNotifyPayload: null,
      }),
    ).rejects.toBeInstanceOf(BusinessException)

    expect(release).toHaveBeenCalledWith(PAYMENT_LOCK_KEY, 'token')
  })
})

describe('PaymentsService.syncOrderWithChannel', () => {
  it('订单已非 PENDING 时直接忽略，不查询渠道', async () => {
    const { repository, findByOrderNo } = fakeRepo()
    findByOrderNo.mockResolvedValueOnce({ ...ORDER, status: 'PAID' })
    const { alipay, queryTrade } = fakeAlipay()
    const { gateway } = fakeGateway()
    const service = createService(repository, alipay, gateway)

    await expect(service.syncOrderWithChannel(ORDER.orderNo)).resolves.toBe('ignored')
    expect(queryTrade).not.toHaveBeenCalled()
  })

  it('渠道返回 TRADE_SUCCESS 时走同一入账逻辑', async () => {
    const { repository, applyPaidAndCredit } = fakeRepo()
    const { alipay, queryTrade } = fakeAlipay({
      query: async () => ({
        code: '10000',
        msg: 'Success',
        tradeStatus: 'TRADE_SUCCESS',
        tradeNo: 't1',
        totalAmount: '10.00',
      }),
    })
    const { gateway } = fakeGateway()
    const service = createService(repository, alipay, gateway)

    await expect(service.syncOrderWithChannel(ORDER.orderNo)).resolves.toBe('paid')
    expect(queryTrade).toHaveBeenCalledWith(ORDER.orderNo)
    expect(applyPaidAndCredit).toHaveBeenCalledWith(
      expect.objectContaining({
        orderNo: ORDER.orderNo,
        outTradeNo: ORDER.orderNo,
        tradeNo: 't1',
        totalAmountCents: 1000,
      }),
    )
  })

  it('主动查单与回调共用同一把订单锁', async () => {
    const { repository } = fakeRepo()
    const { alipay } = fakeAlipay()
    const { gateway } = fakeGateway()
    const { lock, acquireWithRetry, release } = fakeLock()
    const service = createService(repository, alipay, gateway, lock)

    await service.syncOrderWithChannel(ORDER.orderNo)

    expect(acquireWithRetry).toHaveBeenCalledWith(PAYMENT_LOCK_KEY, PAYMENT_LOCK_OPTIONS)
    expect(release).toHaveBeenCalledWith(PAYMENT_LOCK_KEY, 'token')
  })

  it('抢锁失败时抛错交由任务重试，不查询渠道', async () => {
    const { repository } = fakeRepo()
    const { alipay, queryTrade } = fakeAlipay()
    const { gateway } = fakeGateway()
    const { lock, release } = fakeLock(null)
    const service = createService(repository, alipay, gateway, lock)

    await expect(service.syncOrderWithChannel(ORDER.orderNo)).rejects.toThrow()
    expect(queryTrade).not.toHaveBeenCalled()
    expect(release).not.toHaveBeenCalled()
  })

  it('查单按支付流水记录的 outTradeNo 调用渠道，不假设其等于订单号', async () => {
    const { repository, findOutTradeNoByOrderNo, applyPaidAndCredit } = fakeRepo()
    findOutTradeNoByOrderNo.mockResolvedValueOnce('PAY-EXTERNAL-1')
    const { alipay, queryTrade } = fakeAlipay({
      query: async () => ({
        code: '10000',
        msg: 'Success',
        tradeStatus: 'TRADE_SUCCESS',
        tradeNo: 't1',
        totalAmount: '10.00',
      }),
    })
    const { gateway } = fakeGateway()
    const service = createService(repository, alipay, gateway)

    await expect(service.syncOrderWithChannel(ORDER.orderNo)).resolves.toBe('paid')
    expect(queryTrade).toHaveBeenCalledWith('PAY-EXTERNAL-1')
    expect(applyPaidAndCredit).toHaveBeenCalledWith(
      expect.objectContaining({ orderNo: ORDER.orderNo, outTradeNo: 'PAY-EXTERNAL-1' }),
    )
  })

  it('尚未发起过支付的订单直接忽略，不查渠道', async () => {
    const { repository, findOutTradeNoByOrderNo, applyPaidAndCredit } = fakeRepo()
    findOutTradeNoByOrderNo.mockResolvedValueOnce(null)
    const { alipay, queryTrade } = fakeAlipay()
    const { gateway } = fakeGateway()
    const service = createService(repository, alipay, gateway)

    await expect(service.syncOrderWithChannel(ORDER.orderNo)).resolves.toBe('ignored')
    expect(queryTrade).not.toHaveBeenCalled()
    expect(applyPaidAndCredit).not.toHaveBeenCalled()
  })
})

describe('PaymentsService.resolveOrderNoByOutTradeNo', () => {
  it('通过支付流水反查业务订单号，未匹配时返回 null', async () => {
    const { repository, findOrderNoByOutTradeNo } = fakeRepo()
    findOrderNoByOutTradeNo.mockResolvedValueOnce('TL-OTHER')
    const service = createService(repository, fakeAlipay().alipay, fakeGateway().gateway)

    await expect(service.resolveOrderNoByOutTradeNo('OUT-1')).resolves.toBe('TL-OTHER')

    findOrderNoByOutTradeNo.mockResolvedValueOnce(null)
    await expect(service.resolveOrderNoByOutTradeNo('OUT-2')).resolves.toBeNull()
  })
})

describe('PaymentsService.closeExpiredOrder', () => {
  it('订单尚未到期时跳过，不查渠道也不关单', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-14T00:10:00.000Z'))
    try {
      const { repository, findByOrderNo, closePendingOrder } = fakeRepo()
      const { alipay, queryTrade, closeTrade } = fakeAlipay()
      const { gateway } = fakeGateway()
      const service = createService(repository, alipay, gateway)

      await service.closeExpiredOrder(ORDER.orderNo)

      expect(findByOrderNo).toHaveBeenCalledWith(ORDER.orderNo)
      expect(queryTrade).not.toHaveBeenCalled()
      expect(closeTrade).not.toHaveBeenCalled()
      expect(closePendingOrder).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('渠道已支付时转为入账，不再关单', async () => {
    const { repository, closePendingOrder } = fakeRepo()
    const { alipay, closeTrade } = fakeAlipay({
      query: async () => ({
        code: '10000',
        msg: 'Success',
        tradeStatus: 'TRADE_SUCCESS',
        tradeNo: 't1',
        totalAmount: '10.00',
      }),
    })
    const { gateway } = fakeGateway()
    const service = createService(repository, alipay, gateway)

    await service.closeExpiredOrder(ORDER.orderNo)

    expect(closeTrade).not.toHaveBeenCalled()
    expect(closePendingOrder).not.toHaveBeenCalled()
  })

  it('渠道仍待支付时先关渠道再关本地订单', async () => {
    const { repository, closePendingOrder } = fakeRepo()
    const { alipay, closeTrade } = fakeAlipay()
    const { gateway } = fakeGateway()
    const service = createService(repository, alipay, gateway)

    await service.closeExpiredOrder(ORDER.orderNo)

    expect(closeTrade).toHaveBeenCalledWith(ORDER.orderNo)
    expect(closePendingOrder).toHaveBeenCalledWith(ORDER.orderNo)
  })

  it('渠道返回 ACQ.TRADE_NOT_EXIST 视为已关闭，继续关本地订单', async () => {
    const { repository, closePendingOrder } = fakeRepo()
    const { alipay } = fakeAlipay({
      close: async () => ({
        code: '40004',
        msg: 'Business Failed',
        subCode: 'ACQ.TRADE_NOT_EXIST',
      }),
    })
    const { gateway } = fakeGateway()
    const service = createService(repository, alipay, gateway)

    await service.closeExpiredOrder(ORDER.orderNo)

    expect(closePendingOrder).toHaveBeenCalledWith(ORDER.orderNo)
  })

  it('关单返回状态错误时补查一次，已支付则转为入账', async () => {
    const { repository, applyPaidAndCredit, closePendingOrder } = fakeRepo()
    const { alipay, queryTrade } = fakeAlipay({
      close: async () => ({
        code: '40004',
        msg: 'Business Failed',
        subCode: 'ACQ.TRADE_STATUS_ERROR',
      }),
    })
    queryTrade
      .mockResolvedValueOnce({ code: '10000', msg: 'Success', tradeStatus: 'WAIT_BUYER_PAY' })
      .mockResolvedValueOnce({
        code: '10000',
        msg: 'Success',
        tradeStatus: 'TRADE_SUCCESS',
        tradeNo: 't1',
        totalAmount: '10.00',
      })
    const { gateway } = fakeGateway()
    const service = createService(repository, alipay, gateway)

    await service.closeExpiredOrder(ORDER.orderNo)

    expect(queryTrade).toHaveBeenCalledTimes(2)
    expect(applyPaidAndCredit).toHaveBeenCalledWith(
      expect.objectContaining({
        orderNo: ORDER.orderNo,
        outTradeNo: ORDER.orderNo,
        tradeNo: 't1',
        totalAmountCents: 1000,
      }),
    )
    expect(closePendingOrder).not.toHaveBeenCalled()
  })

  it('关单失败且补查仍未支付时抛 PAYMENT_INIT_FAILED（502），并释放锁', async () => {
    const { repository, closePendingOrder } = fakeRepo()
    const { alipay } = fakeAlipay({
      close: async () => ({
        code: '40004',
        msg: 'Business Failed',
        subCode: 'ACQ.TRADE_STATUS_ERROR',
      }),
    })
    const { gateway } = fakeGateway()
    const { lock, release } = fakeLock()
    const service = createService(repository, alipay, gateway, lock)

    const error = await service.closeExpiredOrder(ORDER.orderNo).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.PaymentInitFailed)
    expect((error as BusinessException).getStatus()).toBe(502)
    expect(closePendingOrder).not.toHaveBeenCalled()
    expect(release).toHaveBeenCalledWith(PAYMENT_LOCK_KEY, 'token')
  })

  it('渠道仍待支付时按支付流水 outTradeNo 查单与关单', async () => {
    const { repository, findOutTradeNoByOrderNo, closePendingOrder } = fakeRepo()
    findOutTradeNoByOrderNo.mockResolvedValueOnce('PAY-EXTERNAL-1')
    const { alipay, queryTrade, closeTrade } = fakeAlipay()
    const { gateway } = fakeGateway()
    const service = createService(repository, alipay, gateway)

    await service.closeExpiredOrder(ORDER.orderNo)

    expect(queryTrade).toHaveBeenCalledWith('PAY-EXTERNAL-1')
    expect(closeTrade).toHaveBeenCalledWith('PAY-EXTERNAL-1')
    expect(closePendingOrder).toHaveBeenCalledWith(ORDER.orderNo)
  })

  it('尚未发起过支付时直接关闭本地订单，不调用渠道', async () => {
    const { repository, findOutTradeNoByOrderNo, closePendingOrder } = fakeRepo()
    findOutTradeNoByOrderNo.mockResolvedValueOnce(null)
    const { alipay, queryTrade, closeTrade } = fakeAlipay()
    const { gateway } = fakeGateway()
    const service = createService(repository, alipay, gateway)

    await service.closeExpiredOrder(ORDER.orderNo)

    expect(queryTrade).not.toHaveBeenCalled()
    expect(closeTrade).not.toHaveBeenCalled()
    expect(closePendingOrder).toHaveBeenCalledWith(ORDER.orderNo)
  })

  it('超时关单与回调共用同一把订单锁，抢锁失败抛错交由任务重试', async () => {
    const { repository, findByOrderNo, closePendingOrder } = fakeRepo()
    const { alipay, queryTrade, closeTrade } = fakeAlipay()
    const { gateway } = fakeGateway()
    const { lock, acquireWithRetry, release } = fakeLock(null)
    const service = createService(repository, alipay, gateway, lock)

    await expect(service.closeExpiredOrder(ORDER.orderNo)).rejects.toThrow()

    expect(acquireWithRetry).toHaveBeenCalledWith(PAYMENT_LOCK_KEY, PAYMENT_LOCK_OPTIONS)
    expect(findByOrderNo).not.toHaveBeenCalled()
    expect(queryTrade).not.toHaveBeenCalled()
    expect(closeTrade).not.toHaveBeenCalled()
    expect(closePendingOrder).not.toHaveBeenCalled()
    expect(release).not.toHaveBeenCalled()
  })
})
