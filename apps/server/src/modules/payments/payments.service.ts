import { HttpStatus, Injectable, Logger } from '@nestjs/common'
import { ErrorCode, MessageKey, type PagePayResult, yuanToCents } from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { resolveLanguage, translate } from '../../common/i18n/translate.js'
import { OrdersService } from '../orders/orders.service.js'
import { PaymentGateway } from '../realtime/payment.gateway.js'
import { RedisLockService } from '../redis/redis-lock.service.js'
import { AlipayService, type TradeQueryResult } from './alipay.service.js'
import { type PaidOrderInput, PaymentsRepository } from './payments.repository.js'

/** 支付入账统一锁：回调、主动查单、超时关单共用同一 key，串行化同一订单的全部入账路径。 */
export function paymentLockKey(orderNo: string): string {
  return `lock:payment:${orderNo}`
}

/** 统一入账锁参数：短暂等待覆盖正常处理窗口，抢不到锁时交回调用方重试。 */
const PAYMENT_LOCK_OPTIONS = {
  ttlMs: 30_000,
  attempts: 10,
  intervalMs: 200,
} as const

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name)

  constructor(
    private readonly ordersService: OrdersService,
    private readonly paymentsRepository: PaymentsRepository,
    private readonly alipayService: AlipayService,
    private readonly paymentGateway: PaymentGateway,
    private readonly redisLockService: RedisLockService,
  ) {}

  /**
   * 发起电脑网站支付：顺序为「校验收货 → 校验状态与过期 → 落 INIT 流水 → 签名生成跳转链接」。
   * 订单归属与存在性由 getOwnedOrder 统一保证，他人订单一律 ORDER_NOT_FOUND。
   */
  async createPagePay(
    userId: string,
    orderNo: string,
    acceptLanguage?: string,
  ): Promise<PagePayResult> {
    const { order, productNameKey } = await this.ordersService.getOwnedOrder(userId, orderNo)

    if (order.status !== 'PENDING') {
      throw new BusinessException(
        ErrorCode.OrderStatusInvalid,
        MessageKey.OrderStatusInvalid,
        undefined,
        HttpStatus.CONFLICT,
      )
    }

    if (order.expiredAt.getTime() <= Date.now()) {
      throw new BusinessException(
        ErrorCode.OrderExpired,
        MessageKey.OrderExpired,
        undefined,
        HttpStatus.CONFLICT,
      )
    }

    const outTradeNo = await this.paymentsRepository.ensureInitRecord({
      orderNo: order.orderNo,
      amountCents: order.amountCents,
    })

    try {
      const payUrl = this.alipayService.createPagePayUrl({
        outTradeNo,
        amountCents: order.amountCents,
        // 支付宝收银台直接展示 subject，按请求语言翻译商品名 Key，缺失时由 translate 逐级回退
        subject: translate(productNameKey, { lang: resolveLanguage(acceptLanguage) }),
      })

      return { payUrl }
    } catch {
      // 签名或 SDK 配置异常不向前端泄露细节，统一包装为支付发起失败
      throw new BusinessException(
        ErrorCode.PaymentInitFailed,
        MessageKey.PaymentInitFailed,
        { orderNo },
        HttpStatus.BAD_GATEWAY,
      )
    }
  }

  /**
   * 以统一订单锁串行化入账、主动查单与超时关单，锁只负责减少竞争，
   * 正确性仍由事务行锁与幂等短路兜底；抢不到锁抛错，由调用方决定重试策略。
   */
  private async withPaymentLock<T>(orderNo: string, task: () => Promise<T>): Promise<T> {
    const key = paymentLockKey(orderNo)
    const token = await this.redisLockService.acquireWithRetry(key, PAYMENT_LOCK_OPTIONS)
    if (!token) {
      throw new Error(`订单 ${orderNo} 支付处理锁被占用，稍后重试`)
    }
    try {
      return await task()
    } finally {
      await this.redisLockService.release(key, token)
    }
  }

  /** 按渠道 out_trade_no 反查业务订单号：回调与结果页都通过支付流水映射，不假设两者相等。 */
  async resolveOrderNoByOutTradeNo(outTradeNo: string): Promise<string | null> {
    return this.paymentsRepository.findOrderNoByOutTradeNo(outTradeNo)
  }

  /**
   * 支付成功入账的唯一入口：回调、主动查单、关单前二次确认都走这里，
   * 保证幂等与账本逻辑只有一份实现。
   */
  async confirmPaid(input: PaidOrderInput): Promise<{ credited: boolean }> {
    return this.withPaymentLock(input.orderNo, () => this.applyPaid(input))
  }

  /** 已持有统一订单锁的内部入账实现，避免嵌套加同一把锁。 */
  private async applyPaid(input: PaidOrderInput): Promise<{ credited: boolean }> {
    const outcome = await this.paymentsRepository.applyPaidAndCredit(input)

    if (outcome.kind === 'credited') {
      this.paymentGateway.emitPaymentSuccess(outcome.userId, input.orderNo)
      return { credited: true }
    }

    return { credited: false }
  }

  /**
   * 延迟支付审计：渠道已收款但订单处于终态时，保留渠道成功事实与原始报文，
   * 供人工审核或退款取证；订单状态与钱包均不变。
   */
  async recordLatePayment(input: PaidOrderInput): Promise<void> {
    await this.paymentsRepository.recordChannelSuccess(input)
  }

  /** 主动查单补偿：只处理仍为 PENDING 且已发起过支付的订单，渠道成功则复用入账链路。 */
  async syncOrderWithChannel(orderNo: string): Promise<'paid' | 'ignored'> {
    return this.withPaymentLock(orderNo, async () => {
      const order = await this.paymentsRepository.findByOrderNo(orderNo)
      if (order?.status !== 'PENDING') {
        return 'ignored'
      }

      const outTradeNo = await this.paymentsRepository.findOutTradeNoByOrderNo(orderNo)
      if (!outTradeNo) {
        return 'ignored'
      }

      const trade = await this.alipayService.queryTrade(outTradeNo)
      if (trade.tradeStatus !== 'TRADE_SUCCESS' && trade.tradeStatus !== 'TRADE_FINISHED') {
        return 'ignored'
      }

      await this.creditFromTrade(orderNo, outTradeNo, trade)

      return 'paid'
    })
  }

  /** 主动查单与关单补查共用：把渠道交易快照转成入账输入（调用方须已持有统一订单锁）。 */
  private async creditFromTrade(
    orderNo: string,
    outTradeNo: string,
    trade: TradeQueryResult,
  ): Promise<void> {
    await this.applyPaid({
      orderNo,
      outTradeNo,
      tradeNo: trade.tradeNo ?? '',
      totalAmountCents: yuanToCents(trade.totalAmount ?? '0'),
      rawNotifyPayload: { source: 'trade.query', ...trade },
    })
  }

  /**
   * 超时关单：先确认数据库里的 expiredAt 确实已到，再查单确认渠道侧未支付。
   * 若渠道已支付则转为入账；否则先关渠道再关本地订单。
   */
  async closeExpiredOrder(orderNo: string): Promise<void> {
    return this.withPaymentLock(orderNo, async () => {
      const order = await this.paymentsRepository.findByOrderNo(orderNo)
      if (order?.status !== 'PENDING') {
        return
      }

      // 以数据库 expiredAt 为权威到期时间，任务因时钟偏差或配置错误提前触发时绝不提前关单
      if (order.expiredAt.getTime() > Date.now()) {
        this.logger.warn(`订单 ${orderNo} 尚未到期，跳过关单`)
        return
      }

      const outTradeNo = await this.paymentsRepository.findOutTradeNoByOrderNo(orderNo)
      // 未发起过支付则渠道侧不存在交易，直接关闭本地订单
      if (!outTradeNo) {
        await this.paymentsRepository.closePendingOrder(orderNo)
        return
      }

      const trade = await this.alipayService.queryTrade(outTradeNo)
      if (trade.tradeStatus === 'TRADE_SUCCESS' || trade.tradeStatus === 'TRADE_FINISHED') {
        await this.creditFromTrade(orderNo, outTradeNo, trade)
        return
      }

      const close = await this.alipayService.closeTrade(outTradeNo)
      // ACQ.TRADE_NOT_EXIST 说明渠道侧没有可关闭的交易，等价于已关闭
      if (close.code === '10000' || close.subCode === 'ACQ.TRADE_NOT_EXIST') {
        await this.paymentsRepository.closePendingOrder(orderNo)
        return
      }

      // 查单与关单之间用户可能完成支付，此时关单会因状态不合法失败：
      // 补查一次把竞态收敛为正常入账，避免有效支付被当成关单失败。
      const latest = await this.alipayService.queryTrade(outTradeNo)
      if (latest.tradeStatus === 'TRADE_SUCCESS' || latest.tradeStatus === 'TRADE_FINISHED') {
        await this.creditFromTrade(orderNo, outTradeNo, latest)
        return
      }

      throw new BusinessException(
        ErrorCode.PaymentInitFailed,
        MessageKey.PaymentInitFailed,
        { orderNo },
        HttpStatus.BAD_GATEWAY,
      )
    })
  }
}
