import { ErrorCode, MessageKey } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import type { ConfigService } from '../src/config/config.service.js'
import type { AlipayService } from '../src/modules/payments/alipay.service.js'
import { PaymentNotifyService } from '../src/modules/payments/payment-notify.service.js'
import type { PaymentsService } from '../src/modules/payments/payments.service.js'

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

function fakePayments() {
  const confirmPaid = vi.fn(async () => ({ credited: true }))
  const recordLatePayment = vi.fn(async () => undefined)
  return {
    payments: { confirmPaid, recordLatePayment } as unknown as PaymentsService,
    confirmPaid,
    recordLatePayment,
  }
}

function makeService() {
  const { alipay, verifyNotifySign } = fakeAlipay()
  const { payments, confirmPaid, recordLatePayment } = fakePayments()
  const service = new PaymentNotifyService(fakeConfig(), alipay, payments)
  return {
    service,
    verifyNotifySign,
    confirmPaid,
    recordLatePayment,
  }
}

describe('PaymentNotifyService.handle', () => {
  it('验签失败时返回 false，不入账', async () => {
    const { service, verifyNotifySign, confirmPaid } = makeService()
    verifyNotifySign.mockReturnValueOnce(false)

    await expect(service.handle(RAW_BODY, DECODED)).resolves.toBe(false)

    expect(verifyNotifySign).toHaveBeenCalledWith(DECODED)
    expect(confirmPaid).not.toHaveBeenCalled()
  })

  it('app_id 与配置不一致时返回 false', async () => {
    const { service, confirmPaid } = makeService()

    await expect(service.handle(RAW_BODY, { ...DECODED, app_id: 'other' })).resolves.toBe(false)

    expect(confirmPaid).not.toHaveBeenCalled()
  })

  it('非成功状态确认收到但不处理', async () => {
    const { service, confirmPaid } = makeService()

    await expect(
      service.handle(RAW_BODY, { ...DECODED, trade_status: 'WAIT_BUYER_PAY' }),
    ).resolves.toBe(true)

    expect(confirmPaid).not.toHaveBeenCalled()
  })

  it('缺少 out_trade_no 时返回 false', async () => {
    const { service, confirmPaid } = makeService()

    await expect(service.handle(RAW_BODY, { ...DECODED, out_trade_no: '' })).resolves.toBe(false)

    expect(confirmPaid).not.toHaveBeenCalled()
  })

  it('正常成功时入账', async () => {
    const { service, confirmPaid, recordLatePayment } = makeService()

    await expect(service.handle(RAW_BODY, DECODED)).resolves.toBe(true)

    expect(confirmPaid).toHaveBeenCalledWith({
      orderNo: 'TL1',
      tradeNo: 't1',
      totalAmountCents: 1000,
      rawNotifyPayload: expect.objectContaining({ out_trade_no: 'TL1' }),
    })
    expect(recordLatePayment).not.toHaveBeenCalled()
  })

  it('已关单后延迟支付：审计落库后仍返回 true，避免支付宝重试', async () => {
    const { service, confirmPaid, recordLatePayment } = makeService()
    confirmPaid.mockRejectedValueOnce(
      new BusinessException(ErrorCode.PaymentStatusNotPayable, MessageKey.PaymentStatusNotPayable),
    )

    await expect(service.handle(RAW_BODY, DECODED)).resolves.toBe(true)

    expect(recordLatePayment).toHaveBeenCalledWith({
      orderNo: 'TL1',
      tradeNo: 't1',
      totalAmountCents: 1000,
      rawNotifyPayload: expect.objectContaining({ out_trade_no: 'TL1' }),
    })
  })

  it('其他异常（含入账锁被占用）返回 false，交由支付宝重试', async () => {
    const { service, confirmPaid, recordLatePayment } = makeService()
    confirmPaid.mockRejectedValueOnce(new Error('订单 TL1 支付处理锁被占用，稍后重试'))

    await expect(service.handle(RAW_BODY, DECODED)).resolves.toBe(false)

    expect(recordLatePayment).not.toHaveBeenCalled()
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
