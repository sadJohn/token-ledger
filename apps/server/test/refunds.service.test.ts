import { HttpStatus } from '@nestjs/common'
import { ErrorCode, MessageKey, type RefundRequest, type RefundResult } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import type { OrderNoService } from '../src/modules/order-no/order-no.service.js'
import type { AlipayService } from '../src/modules/payments/alipay.service.js'
import type { RedisLockService } from '../src/modules/redis/redis-lock.service.js'
import type { RefundsRepository } from '../src/modules/refunds/refunds.repository.js'
import { RefundsService } from '../src/modules/refunds/refunds.service.js'

const REFUND_NO = 'RF20261215000001'
const ORDER_NO = 'TL20261215000001'

function successResult(): RefundResult {
  return {
    refundNo: REFUND_NO,
    orderNo: ORDER_NO,
    refundAmountCents: 400,
    status: 'SUCCESS',
    orderStatus: 'REFUNDED',
    deductedPoints: 400,
    subscriptionExpiresAt: null,
  }
}

function refundRequest(overrides: Partial<RefundRequest> = {}): RefundRequest {
  return {
    orderNo: ORDER_NO,
    refundAmountCents: 400,
    reason: '用户申请',
    idempotencyKey: 'idem-0001',
    ...overrides,
  }
}

interface Fakes {
  repository: RefundsRepository
  alipay: AlipayService
  orderNo: OrderNoService
  lock: RedisLockService
  findByIdempotencyKey: ReturnType<typeof vi.fn>
  beginRefund: ReturnType<typeof vi.fn>
  finishRefund: ReturnType<typeof vi.fn>
  failAndRollback: ReturnType<typeof vi.fn>
  refundTrade: ReturnType<typeof vi.fn>
  queryRefund: ReturnType<typeof vi.fn>
  next: ReturnType<typeof vi.fn>
  acquireWithRetry: ReturnType<typeof vi.fn>
  release: ReturnType<typeof vi.fn>
}

function makeFakes(lockToken: string | null = 'token'): Fakes {
  const findByIdempotencyKey = vi.fn(async () => null)
  const beginRefund = vi.fn(async () => ({
    kind: 'processing' as const,
    deductedPoints: 400,
    rollbackDays: 0,
    outTradeNo: 'OUT-1',
  }))
  const finishRefund = vi.fn(async () => successResult())
  const failAndRollback = vi.fn(async () => undefined)
  const refundTrade = vi.fn(async () => ({ code: '10000', msg: 'Success' }))
  const queryRefund = vi.fn(async () => ({ code: '10000', refundStatus: 'REFUND_SUCCESS' }))
  const next = vi.fn(async () => REFUND_NO)
  const acquireWithRetry = vi.fn(async () => lockToken)
  const release = vi.fn(async () => undefined)

  return {
    repository: {
      findByIdempotencyKey,
      beginRefund,
      finishRefund,
      failAndRollback,
    } as unknown as RefundsRepository,
    alipay: { refundTrade, queryRefund } as unknown as AlipayService,
    orderNo: { next } as unknown as OrderNoService,
    lock: { acquireWithRetry, release } as unknown as RedisLockService,
    findByIdempotencyKey,
    beginRefund,
    finishRefund,
    failAndRollback,
    refundTrade,
    queryRefund,
    next,
    acquireWithRetry,
    release,
  }
}

function makeService(fakes: Fakes): RefundsService {
  return new RefundsService(fakes.repository, fakes.alipay, fakes.orderNo, fakes.lock)
}

describe('RefundsService.refund', () => {
  it('渠道返回 10000 时 finishRefund 并返回 SUCCESS', async () => {
    const fakes = makeFakes()
    const service = makeService(fakes)

    const result = await service.refund(refundRequest())

    expect(fakes.refundTrade).toHaveBeenCalledWith({
      outTradeNo: 'OUT-1',
      refundNo: REFUND_NO,
      refundAmountCents: 400,
    })
    expect(fakes.finishRefund).toHaveBeenCalledWith({ refundNo: REFUND_NO })
    expect(fakes.failAndRollback).not.toHaveBeenCalled()
    expect(result.status).toBe('SUCCESS')
  })

  it('渠道抛错但 queryRefund 返回 REFUND_SUCCESS 时仍按成功处理', async () => {
    const fakes = makeFakes()
    fakes.refundTrade.mockRejectedValueOnce(new Error('504 timeout'))
    const service = makeService(fakes)

    const result = await service.refund(refundRequest())

    expect(fakes.queryRefund).toHaveBeenCalledWith({ outTradeNo: 'OUT-1', refundNo: REFUND_NO })
    expect(fakes.finishRefund).toHaveBeenCalledWith({ refundNo: REFUND_NO })
    expect(fakes.failAndRollback).not.toHaveBeenCalled()
    expect(result.status).toBe('SUCCESS')
  })

  it('渠道抛错且 queryRefund 返回非成功时回滚并抛 REFUND_CHANNEL_FAILED（502）', async () => {
    const fakes = makeFakes()
    fakes.refundTrade.mockRejectedValueOnce(new Error('504 timeout'))
    fakes.queryRefund.mockResolvedValueOnce({ code: '10000', refundStatus: 'REFUND_FAIL' })
    const service = makeService(fakes)

    const error = (await service.refund(refundRequest()).catch((caught: unknown) => caught)) as
      | BusinessException
      | undefined

    expect(error).toBeInstanceOf(BusinessException)
    expect(error?.code).toBe(ErrorCode.RefundChannelFailed)
    expect(error?.getStatus()).toBe(HttpStatus.BAD_GATEWAY)
    expect(fakes.failAndRollback).toHaveBeenCalledWith(REFUND_NO)
    expect(fakes.finishRefund).not.toHaveBeenCalled()
  })

  it('queryRefund 自身抛错时同样回滚并抛 REFUND_CHANNEL_FAILED', async () => {
    const fakes = makeFakes()
    fakes.refundTrade.mockRejectedValueOnce(new Error('504 timeout'))
    fakes.queryRefund.mockRejectedValueOnce(new Error('query failed'))
    const service = makeService(fakes)

    const error = (await service.refund(refundRequest()).catch((caught: unknown) => caught)) as
      | BusinessException
      | undefined

    expect(error).toBeInstanceOf(BusinessException)
    expect(error?.code).toBe(ErrorCode.RefundChannelFailed)
    expect(fakes.failAndRollback).toHaveBeenCalledWith(REFUND_NO)
    expect(fakes.finishRefund).not.toHaveBeenCalled()
  })

  it('beginRefund 抛业务异常时不调渠道、不回滚，原样抛出', async () => {
    const fakes = makeFakes()
    fakes.beginRefund.mockRejectedValueOnce(
      new BusinessException(
        ErrorCode.RefundExceedsRefundable,
        MessageKey.RefundExceedsRefundable,
        undefined,
        HttpStatus.CONFLICT,
      ),
    )
    const service = makeService(fakes)

    const error = (await service.refund(refundRequest()).catch((caught: unknown) => caught)) as
      | BusinessException
      | undefined

    expect(error).toBeInstanceOf(BusinessException)
    expect(error?.code).toBe(ErrorCode.RefundExceedsRefundable)
    expect(fakes.refundTrade).not.toHaveBeenCalled()
    expect(fakes.failAndRollback).not.toHaveBeenCalled()
  })

  it('findByIdempotencyKey 命中时直接返回已有结果，不生成新 refundNo、不调渠道', async () => {
    const fakes = makeFakes()
    const existing = successResult()
    fakes.findByIdempotencyKey.mockResolvedValueOnce(existing)
    const service = makeService(fakes)

    const result = await service.refund(refundRequest())

    expect(result).toBe(existing)
    expect(fakes.next).not.toHaveBeenCalled()
    expect(fakes.beginRefund).not.toHaveBeenCalled()
    expect(fakes.refundTrade).not.toHaveBeenCalled()
  })

  it('抢锁失败时抛 REFUND_STATUS_INVALID（409），不调渠道', async () => {
    const fakes = makeFakes(null)
    const service = makeService(fakes)

    const error = (await service.refund(refundRequest()).catch((caught: unknown) => caught)) as
      | BusinessException
      | undefined

    expect(error).toBeInstanceOf(BusinessException)
    expect(error?.code).toBe(ErrorCode.RefundStatusInvalid)
    expect(error?.getStatus()).toBe(HttpStatus.CONFLICT)
    expect(fakes.refundTrade).not.toHaveBeenCalled()
    expect(fakes.release).not.toHaveBeenCalled()
  })
})
