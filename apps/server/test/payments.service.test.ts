import { ErrorCode, MessageKey } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import type { OrderEntity, OrderWithProduct } from '../src/modules/orders/orders.repository.js'
import type { OrdersService } from '../src/modules/orders/orders.service.js'
import type { AlipayService } from '../src/modules/payments/alipay.service.js'
import type { PaymentsRepository } from '../src/modules/payments/payments.repository.js'
import { PaymentsService } from '../src/modules/payments/payments.service.js'
import type { PaymentGateway } from '../src/modules/realtime/payment.gateway.js'
import type { RedisLockService } from '../src/modules/redis/redis-lock.service.js'

const ORDER_NO = 'TL20261214000001'
const CREATED_AT = new Date('2026-12-14T00:00:00.000Z')

function orderWith(overrides: Partial<OrderEntity>): OrderWithProduct {
  return {
    order: {
      id: '0192f4c2-0000-7000-8000-0000000000bb',
      orderNo: ORDER_NO,
      userId: 'u1',
      productId: '0192f4c2-0000-7000-8000-000000000001',
      amountCents: 1999,
      status: 'PENDING',
      expiredAt: new Date(Date.now() + 60_000),
      paidAt: null,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
      ...overrides,
    },
    productNameKey: 'products.point_pack_1000.name',
  }
}

function fakeOrders(result: OrderWithProduct | BusinessException) {
  return {
    getOwnedOrder: vi.fn(async () => {
      if (result instanceof BusinessException) throw result
      return result
    }),
  } as unknown as OrdersService
}

function fakeRepository() {
  const ensureInitRecord = vi.fn(async () => ORDER_NO)
  return { repository: { ensureInitRecord } as unknown as PaymentsRepository, ensureInitRecord }
}

function fakeAlipay() {
  const createPagePayUrl = vi.fn(() => 'https://pay.example.com/x')
  return { alipay: { createPagePayUrl } as unknown as AlipayService, createPagePayUrl }
}

/** createPagePay 不触发推送，这里只补构造参数。 */
function fakeGateway() {
  return { emitPaymentSuccess: vi.fn() } as unknown as PaymentGateway
}

describe('PaymentsService.createPagePay', () => {
  it('已过期的 PENDING 订单抛 ORDER_EXPIRED，且不写流水、不调支付宝', async () => {
    const { repository, ensureInitRecord } = fakeRepository()
    const { alipay, createPagePayUrl } = fakeAlipay()
    const service = new PaymentsService(
      fakeOrders(orderWith({ expiredAt: new Date(Date.now() - 60_000) })),
      repository,
      alipay,
      fakeGateway(),
      {} as unknown as RedisLockService,
    )

    const error = await service.createPagePay('u1', ORDER_NO).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.OrderExpired)
    expect(ensureInitRecord).not.toHaveBeenCalled()
    expect(createPagePayUrl).not.toHaveBeenCalled()
  })

  it('非 PENDING 订单抛 ORDER_STATUS_INVALID，且不写流水、不调支付宝', async () => {
    const { repository, ensureInitRecord } = fakeRepository()
    const { alipay, createPagePayUrl } = fakeAlipay()
    const service = new PaymentsService(
      fakeOrders(orderWith({ status: 'CLOSED' })),
      repository,
      alipay,
      fakeGateway(),
      {} as unknown as RedisLockService,
    )

    const error = await service.createPagePay('u1', ORDER_NO).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.OrderStatusInvalid)
    expect(ensureInitRecord).not.toHaveBeenCalled()
    expect(createPagePayUrl).not.toHaveBeenCalled()
  })

  it('正常 PENDING 订单先写 INIT 流水，再返回支付宝跳转链接', async () => {
    const { repository, ensureInitRecord } = fakeRepository()
    const { alipay, createPagePayUrl } = fakeAlipay()
    const service = new PaymentsService(
      fakeOrders(orderWith({})),
      repository,
      alipay,
      fakeGateway(),
      {} as unknown as RedisLockService,
    )

    const result = await service.createPagePay('u1', ORDER_NO)

    expect(ensureInitRecord).toHaveBeenCalledWith({ orderNo: ORDER_NO, amountCents: 1999 })
    expect(createPagePayUrl).toHaveBeenCalledWith({
      outTradeNo: ORDER_NO,
      amountCents: 1999,
      subject: '算力点卡 · 1000 积分',
    })
    expect(result).toEqual({ payUrl: 'https://pay.example.com/x' })
  })

  it('按请求头 Accept-Language 翻译支付宝 subject', async () => {
    const { repository } = fakeRepository()
    const { alipay, createPagePayUrl } = fakeAlipay()
    const service = new PaymentsService(
      fakeOrders({ ...orderWith({}), productNameKey: 'products.subscription_30d.name' }),
      repository,
      alipay,
      fakeGateway(),
      {} as unknown as RedisLockService,
    )

    await service.createPagePay('u1', ORDER_NO, 'en-US,en;q=0.9')

    expect(createPagePayUrl).toHaveBeenCalledWith(
      expect.objectContaining({ subject: 'Subscription · 30 Days' }),
    )
  })

  it('商品名 Key 缺失翻译时回退为 Key 本身，不影响发起支付', async () => {
    const { repository } = fakeRepository()
    const { alipay, createPagePayUrl } = fakeAlipay()
    const service = new PaymentsService(
      fakeOrders({ ...orderWith({}), productNameKey: 'products.unknown.name' }),
      repository,
      alipay,
      fakeGateway(),
      {} as unknown as RedisLockService,
    )

    await service.createPagePay('u1', ORDER_NO, 'en-US')

    expect(createPagePayUrl).toHaveBeenCalledWith(
      expect.objectContaining({ subject: 'products.unknown.name' }),
    )
  })

  it('支付宝初始化失败时包装为 PAYMENT_INIT_FAILED（502）', async () => {
    const { repository } = fakeRepository()
    const { alipay, createPagePayUrl } = fakeAlipay()
    createPagePayUrl.mockImplementation(() => {
      throw new Error('sign failed')
    })
    const service = new PaymentsService(
      fakeOrders(orderWith({})),
      repository,
      alipay,
      fakeGateway(),
      {} as unknown as RedisLockService,
    )

    const error = await service.createPagePay('u1', ORDER_NO).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.PaymentInitFailed)
    expect((error as BusinessException).messageKey).toBe(MessageKey.PaymentInitFailed)
    expect((error as BusinessException).getStatus()).toBe(502)
  })
})
