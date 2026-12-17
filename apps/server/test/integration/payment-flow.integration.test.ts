import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { ConfigService } from '../../src/config/config.service.js'
import type { OrdersService } from '../../src/modules/orders/orders.service.js'
import type { AlipayService } from '../../src/modules/payments/alipay.service.js'
import { PaymentNotifyService } from '../../src/modules/payments/payment-notify.service.js'
import { PaymentsRepository } from '../../src/modules/payments/payments.repository.js'
import { PaymentsService } from '../../src/modules/payments/payments.service.js'
import type { PaymentGateway } from '../../src/modules/realtime/payment.gateway.js'
import { RedisService } from '../../src/modules/redis/redis.service.js'
import { RedisLockService } from '../../src/modules/redis/redis-lock.service.js'
import {
  cleanup,
  countLedger,
  createInitPayment,
  createOrder,
  createProduct,
  createUser,
  readOrderStatus,
  readPaymentRecord,
  readWalletBalance,
} from './fixtures.js'

// 真实依赖：Postgres（行锁 + 唯一索引）、Redis（分布式锁）；渠道与推送用替身
const config = new ConfigService()
const redisService = new RedisService(config)
const lockService = new RedisLockService(redisService)
const repository = new PaymentsRepository()

const queryTrade = vi.fn()
const closeTrade = vi.fn()
const emitPaymentSuccess = vi.fn()

const alipay = {
  verifyNotifySign: () => true,
  queryTrade,
  closeTrade,
} as unknown as AlipayService

const payments = new PaymentsService(
  {} as unknown as OrdersService,
  repository,
  alipay,
  { emitPaymentSuccess } as unknown as PaymentGateway,
  lockService,
)
const notify = new PaymentNotifyService(config, alipay, payments)

const scope: { userId?: string; productId?: string; orderNos: string[] } = { orderNos: [] }

afterEach(async () => {
  await cleanup(scope)
  scope.userId = undefined
  scope.productId = undefined
  scope.orderNos = []
})

afterAll(async () => {
  await redisService.onModuleDestroy()
})

interface PaymentScenario {
  userId: string
  orderNo: string
  outTradeNo: string
}

/** 每个用例独立用户 / 商品 / 订单，避免并发用例之间共享行锁；outTradeNo 故意与 orderNo 不同。 */
async function createScenario(): Promise<PaymentScenario> {
  const userId = await createUser('it-notify')
  const product = await createProduct()
  const orderNo = `TL-IT-${randomUUID()}`
  const outTradeNo = `OUT-IT-${randomUUID()}`
  await createOrder({ userId, productId: product.id, orderNo })
  await createInitPayment(orderNo, 1000, { outTradeNo })

  scope.userId = userId
  scope.productId = product.id
  scope.orderNos.push(orderNo)

  return { userId, orderNo, outTradeNo }
}

function notifyBody(
  outTradeNo: string,
  overrides: Record<string, string> = {},
): Record<string, string> {
  return {
    out_trade_no: outTradeNo,
    total_amount: '10.00',
    trade_status: 'TRADE_SUCCESS',
    app_id: config.get('ALIPAY_APP_ID'),
    trade_no: `TRADE-${randomUUID()}`,
    ...overrides,
  }
}

function rawBodyOf(decoded: Record<string, string>): string {
  return new URLSearchParams(decoded).toString()
}

describe('支付宝回调入账', () => {
  it('同一订单并发 10 次回调只入账一次', async () => {
    const { userId, orderNo, outTradeNo } = await createScenario()
    const decoded = notifyBody(outTradeNo)
    const rawBody = rawBodyOf(decoded)

    const results = await Promise.all(
      Array.from({ length: 10 }, () => notify.handle(rawBody, decoded)),
    )

    expect(results.every(Boolean)).toBe(true)
    expect(await readWalletBalance(userId)).toBe(1000)
    expect(await countLedger(userId, 'RECHARGE')).toBe(1)
    expect(await readOrderStatus(orderNo)).toBe('PAID')
    const record = await readPaymentRecord(orderNo)
    expect(record?.outTradeNo).toBe(outTradeNo)
    expect(record?.status).toBe('SUCCESS')
    expect(record?.tradeNo).toBe(decoded.trade_no)
  })

  it('回调金额与订单金额不一致时账本零变化', async () => {
    const { userId, orderNo, outTradeNo } = await createScenario()
    const decoded = notifyBody(outTradeNo, { total_amount: '9.99' })

    await expect(notify.handle(rawBodyOf(decoded), decoded)).resolves.toBe(false)

    expect(await readWalletBalance(userId)).toBe(0)
    expect(await countLedger(userId, 'RECHARGE')).toBe(0)
    // 事务整体回滚，订单保持待支付
    expect(await readOrderStatus(orderNo)).toBe('PENDING')
  })

  it('主动查单补偿与 notify 共用幂等逻辑，只入账一次', async () => {
    const { userId, orderNo, outTradeNo } = await createScenario()
    queryTrade.mockResolvedValue({
      code: '10000',
      msg: 'Success',
      tradeStatus: 'TRADE_SUCCESS',
      tradeNo: `TRADE-${randomUUID()}`,
      totalAmount: '10.00',
    })

    await expect(payments.syncOrderWithChannel(orderNo)).resolves.toBe('paid')
    expect(queryTrade).toHaveBeenCalledWith(outTradeNo)
    await expect(payments.syncOrderWithChannel(orderNo)).resolves.toBe('ignored')

    expect(await readWalletBalance(userId)).toBe(1000)
    expect(await countLedger(userId, 'RECHARGE')).toBe(1)
    expect(await readOrderStatus(orderNo)).toBe('PAID')
    queryTrade.mockReset()
  })

  it('已关单后收到支付成功回调保持 CLOSED 且不发积分', async () => {
    const { userId, orderNo, outTradeNo } = await createScenario()
    await repository.closePendingOrder(orderNo)
    const decoded = notifyBody(outTradeNo)

    // 已收到资金事实，回 success 停止渠道重试，转人工审核
    await expect(notify.handle(rawBodyOf(decoded), decoded)).resolves.toBe(true)

    expect(await readOrderStatus(orderNo)).toBe('CLOSED')
    expect(await readWalletBalance(userId)).toBe(0)
    expect(await countLedger(userId, 'RECHARGE')).toBe(0)
    const record = await readPaymentRecord(orderNo)
    expect(record?.status).toBe('SUCCESS')
    expect(record?.tradeNo).toBe(decoded.trade_no)
  })
})
