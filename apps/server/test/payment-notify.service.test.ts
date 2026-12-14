import { ErrorCode, MessageKey } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import type { ConfigService } from '../src/config/config.service.js'
import type { AlipayService } from '../src/modules/payments/alipay.service.js'
import { PaymentNotifyService } from '../src/modules/payments/payment-notify.service.js'
import type { PaymentsService } from '../src/modules/payments/payments.service.js'
import type { RedisLockService } from '../src/modules/redis/redis-lock.service.js'

const RAW_BODY =
  'out_trade_no=TL1&total_amount=10.00&trade_status=TRADE_SUCCESS&app_id=app-1&trade_no=t1'
const DECODED = {
  out_trade_no: 'TL1',
  total_amount: '10.00',
  trade_status: 'TRADE_SUCCESS',
  app_id: 'app-1',
  trade_no: 't1',
}

function fakeConfig() {
  return {
    get: (key: string) => (key === 'ALIPAY_APP_ID' ? 'app-1' : ''),
  } as unknown as ConfigService
}

function fakeAlipay() {
  const verifyNotifySign = vi.fn(() => true)
  return { alipay: { verifyNotifySign } as unknown as AlipayService, verifyNotifySign }
}

function fakeLock(token: string | null = 'token') {
  const acquireWithRetry = vi.fn(async () => token)
  const release = vi.fn(async () => undefined)
  return {
    lock: { acquireWithRetry, release } as unknown as RedisLockService,
    acquireWithRetry,
    release,
  }
}

function fakePayments() {
  const confirmPaid = vi.fn(async () => ({ credited: true }))
  const recordLatePayment = vi.fn(async () => undefined)
  return {
    payments: { confirmPaid, recordLatePayment } as unknown as PaymentsService,
    confirmPaid,
    recordLatePayment,
  }
}

function makeService(overrides: { lockToken?: string | null } = {}) {
  const { alipay, verifyNotifySign } = fakeAlipay()
  const { lock, acquireWithRetry, release } = fakeLock(overrides.lockToken)
  const { payments, confirmPaid, recordLatePayment } = fakePayments()
  const service = new PaymentNotifyService(fakeConfig(), alipay, lock, payments)
  return {
    service,
    verifyNotifySign,
    acquireWithRetry,
    release,
    confirmPaid,
    recordLatePayment,
  }
}

describe('PaymentNotifyService.handle', () => {
  it('验签失败时返回 false，不抢锁也不入账', async () => {
    const { service, verifyNotifySign, acquireWithRetry, confirmPaid } = makeService()
    verifyNotifySign.mockReturnValueOnce(false)

    await expect(service.handle(RAW_BODY, DECODED)).resolves.toBe(false)

    expect(verifyNotifySign).toHaveBeenCalledWith(DECODED)
    expect(acquireWithRetry).not.toHaveBeenCalled()
    expect(confirmPaid).not.toHaveBeenCalled()
  })

  it('app_id 与配置不一致时返回 false', async () => {
    const { service, confirmPaid } = makeService()

    await expect(service.handle(RAW_BODY, { ...DECODED, app_id: 'other' })).resolves.toBe(false)

    expect(confirmPaid).not.toHaveBeenCalled()
  })

  it('非成功状态确认收到但不处理', async () => {
    const { service, acquireWithRetry, confirmPaid } = makeService()

    await expect(
      service.handle(RAW_BODY, { ...DECODED, trade_status: 'WAIT_BUYER_PAY' }),
    ).resolves.toBe(true)

    expect(acquireWithRetry).not.toHaveBeenCalled()
    expect(confirmPaid).not.toHaveBeenCalled()
  })

  it('缺少 out_trade_no 时返回 false', async () => {
    const { service, acquireWithRetry } = makeService()

    await expect(service.handle(RAW_BODY, { ...DECODED, out_trade_no: '' })).resolves.toBe(false)

    expect(acquireWithRetry).not.toHaveBeenCalled()
  })

  it('抢锁失败时返回 false，交由支付宝重试', async () => {
    const { service, confirmPaid, release } = makeService({ lockToken: null })

    await expect(service.handle(RAW_BODY, DECODED)).resolves.toBe(false)

    expect(confirmPaid).not.toHaveBeenCalled()
    expect(release).not.toHaveBeenCalled()
  })

  it('正常成功时入账并释放锁', async () => {
    const { service, acquireWithRetry, confirmPaid, recordLatePayment, release } = makeService()

    await expect(service.handle(RAW_BODY, DECODED)).resolves.toBe(true)

    expect(acquireWithRetry).toHaveBeenCalledWith('lock:payment:notify:TL1', {
      ttlMs: 30_000,
      attempts: 10,
      intervalMs: 200,
    })
    expect(confirmPaid).toHaveBeenCalledWith({
      orderNo: 'TL1',
      tradeNo: 't1',
      totalAmountCents: 1000,
      rawNotifyPayload: expect.objectContaining({ out_trade_no: 'TL1' }),
    })
    expect(recordLatePayment).not.toHaveBeenCalled()
    expect(release).toHaveBeenCalledWith('lock:payment:notify:TL1', 'token')
  })

  it('已关单后延迟支付：审计落库后仍返回 true，避免支付宝重试', async () => {
    const { service, confirmPaid, recordLatePayment, release } = makeService()
    confirmPaid.mockRejectedValueOnce(
      new BusinessException(
        ErrorCode.PaymentStatusNotPayable,
        MessageKey.PaymentStatusNotPayable,
      ),
    )

    await expect(service.handle(RAW_BODY, DECODED)).resolves.toBe(true)

    expect(recordLatePayment).toHaveBeenCalledWith({
      orderNo: 'TL1',
      tradeNo: 't1',
      totalAmountCents: 1000,
      rawNotifyPayload: expect.objectContaining({ out_trade_no: 'TL1' }),
    })
    expect(release).toHaveBeenCalled()
  })

  it('其他异常返回 false，交由支付宝重试', async () => {
    const { service, confirmPaid, recordLatePayment, release } = makeService()
    confirmPaid.mockRejectedValueOnce(new Error('db down'))

    await expect(service.handle(RAW_BODY, DECODED)).resolves.toBe(false)

    expect(recordLatePayment).not.toHaveBeenCalled()
    expect(release).toHaveBeenCalled()
  })

  it('金额不符属于不可重试错误，返回 false 且不落延迟支付审计', async () => {
    const { service, confirmPaid, recordLatePayment } = makeService()
    confirmPaid.mockRejectedValueOnce(
      new BusinessException(ErrorCode.PaymentAmountMismatch, MessageKey.PaymentAmountMismatch),
    )

    await expect(service.handle(RAW_BODY, DECODED)).resolves.toBe(false)

    expect(recordLatePayment).not.toHaveBeenCalled()
  })
})