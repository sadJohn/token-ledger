import { HttpStatus, Injectable, Logger } from '@nestjs/common'
import { ErrorCode, MessageKey, type PagePayResult, yuanToCents } from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { resolveLanguage, translate } from '../../common/i18n/translate.js'
import { OrdersService } from '../orders/orders.service.js'
import { PaymentGateway } from '../realtime/payment.gateway.js'
import { AlipayService, type TradeQueryResult } from './alipay.service.js'
import { type PaidOrderInput, PaymentsRepository } from './payments.repository.js'

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name)

  constructor(
    private readonly ordersService: OrdersService,
    private readonly paymentsRepository: PaymentsRepository,
    private readonly alipayService: AlipayService,
    private readonly paymentGateway: PaymentGateway,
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

    await this.paymentsRepository.ensureInitRecord({
      orderNo: order.orderNo,
      amountCents: order.amountCents,
    })

    try {
      const payUrl = this.alipayService.createPagePayUrl({
        orderNo: order.orderNo,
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
   * 支付成功入账的唯一入口：回调、主动查单、关单前二次确认都走这里，
   * 保证幂等与账本逻辑只有一份实现。
   */
  async confirmPaid(input: PaidOrderInput): Promise<{ credited: boolean }> {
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

  /** 主动查单补偿：只处理仍为 PENDING 的订单，渠道成功则复用入账链路。 */
  async syncOrderWithChannel(orderNo: string): Promise<'paid' | 'ignored'> {
    const order = await this.paymentsRepository.findByOrderNo(orderNo)
    if (order?.status !== 'PENDING') {
      return 'ignored'
    }

    const trade = await this.alipayService.queryTrade(orderNo)
    if (trade.tradeStatus !== 'TRADE_SUCCESS' && trade.tradeStatus !== 'TRADE_FINISHED') {
      return 'ignored'
    }

    await this.creditFromTrade(orderNo, trade)

    return 'paid'
  }

  /** 主动查单与关单补查共用：把渠道交易快照转成入账输入。 */
  private async creditFromTrade(orderNo: string, trade: TradeQueryResult): Promise<void> {
    await this.confirmPaid({
      orderNo,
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
    const order = await this.paymentsRepository.findByOrderNo(orderNo)
    if (order?.status !== 'PENDING') {
      return
    }

    // 以数据库 expiredAt 为权威到期时间，任务因时钟偏差或配置错误提前触发时绝不提前关单
    if (order.expiredAt.getTime() > Date.now()) {
      this.logger.warn(`订单 ${orderNo} 尚未到期，跳过关单`)
      return
    }

    const trade = await this.alipayService.queryTrade(orderNo)
    if (trade.tradeStatus === 'TRADE_SUCCESS' || trade.tradeStatus === 'TRADE_FINISHED') {
      await this.creditFromTrade(orderNo, trade)
      return
    }

    const close = await this.alipayService.closeTrade(orderNo)
    // ACQ.TRADE_NOT_EXIST 说明渠道侧没有可关闭的交易，等价于已关闭
    if (close.code === '10000' || close.subCode === 'ACQ.TRADE_NOT_EXIST') {
      await this.paymentsRepository.closePendingOrder(orderNo)
      return
    }

    // 查单与关单之间用户可能完成支付，此时关单会因状态不合法失败：
    // 补查一次把竞态收敛为正常入账，避免有效支付被当成关单失败。
    const latest = await this.alipayService.queryTrade(orderNo)
    if (latest.tradeStatus === 'TRADE_SUCCESS' || latest.tradeStatus === 'TRADE_FINISHED') {
      await this.creditFromTrade(orderNo, latest)
      return
    }

    throw new BusinessException(
      ErrorCode.PaymentInitFailed,
      MessageKey.PaymentInitFailed,
      { orderNo },
      HttpStatus.BAD_GATEWAY,
    )
  }
}
