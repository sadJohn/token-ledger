import { Injectable, Logger } from '@nestjs/common'
import { ErrorCode, yuanToCents } from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { ConfigService } from '../../config/config.service.js'
import { RedisLockService } from '../redis/redis-lock.service.js'
import { AlipayService } from './alipay.service.js'
import { PaymentsService } from './payments.service.js'

const LOCK_TTL_MS = 30_000
const LOCK_ATTEMPTS = 10
const LOCK_INTERVAL_MS = 200
const SUCCESS_TRADE_STATUSES = new Set(['TRADE_SUCCESS', 'TRADE_FINISHED'])

@Injectable()
export class PaymentNotifyService {
  private readonly logger = new Logger(PaymentNotifyService.name)

  constructor(
    private readonly configService: ConfigService,
    private readonly alipayService: AlipayService,
    private readonly redisLock: RedisLockService,
    private readonly paymentsService: PaymentsService,
  ) {}

  /** 返回 true 时向支付宝回 success；false 时回 failure，让支付宝按自身策略重试。 */
  async handle(rawBody: string, decodedBody: Record<string, string>): Promise<boolean> {
    if (rawBody === '') {
      this.logger.warn('支付宝回调空报文')
      return false
    }

    // checkNotifySignV2 的语义是「不再对 value 做 decode」，因此必须传已解码的表单对象；
    // 传原始编码串会让含 + / % 的字段与支付宝签名不一致。
    if (!this.alipayService.verifyNotifySign(decodedBody)) {
      this.logger.error(`支付宝回调验签失败: orderNo=${decodedBody.out_trade_no ?? 'unknown'}`)
      return false
    }

    if (decodedBody.app_id !== this.configService.get('ALIPAY_APP_ID')) {
      this.logger.error(
        `支付宝回调 app_id 不匹配: orderNo=${decodedBody.out_trade_no ?? 'unknown'}`,
      )
      return false
    }

    if (!SUCCESS_TRADE_STATUSES.has(decodedBody.trade_status ?? '')) {
      return true
    }

    const orderNo = decodedBody.out_trade_no
    const totalAmount = decodedBody.total_amount
    if (!orderNo || !totalAmount) {
      this.logger.error(`支付宝回调缺少必要字段: orderNo=${orderNo ?? 'unknown'}`)
      return false
    }

    let totalAmountCents: number
    try {
      totalAmountCents = yuanToCents(totalAmount)
    } catch {
      this.logger.error(`支付宝回调金额非法: orderNo=${orderNo} totalAmount=${totalAmount}`)
      return false
    }

    const key = `lock:payment:notify:${orderNo}`
    const token = await this.redisLock.acquireWithRetry(key, {
      ttlMs: LOCK_TTL_MS,
      attempts: LOCK_ATTEMPTS,
      intervalMs: LOCK_INTERVAL_MS,
    })
    if (!token) {
      this.logger.warn(`支付回调抢锁失败，交由支付宝重试: orderNo=${orderNo}`)
      return false
    }

    const input = {
      orderNo,
      tradeNo: decodedBody.trade_no ?? '',
      totalAmountCents,
      rawNotifyPayload: decodedBody,
    }

    try {
      await this.paymentsService.confirmPaid(input)
      return true
    } catch (error) {
      if (error instanceof BusinessException && error.code === ErrorCode.PaymentStatusNotPayable) {
        // 已关单后仍收到成功回调：订单保持终态，但把渠道成功事实落库供人工审核/退款取证
        this.logger.error(
          `支付成功但订单不可入账，已转人工审核: orderNo=${orderNo} tradeNo=${input.tradeNo} amountCents=${totalAmountCents}`,
        )
        try {
          await this.paymentsService.recordLatePayment(input)
        } catch (auditError) {
          this.logger.error(
            `延迟支付审计落库失败: orderNo=${orderNo} reason=${auditError instanceof Error ? auditError.message : String(auditError)}`,
          )
        }
        return true
      }

      this.logger.error(
        `支付回调处理失败: orderNo=${orderNo} reason=${error instanceof Error ? error.message : String(error)}`,
      )
      return false
    } finally {
      await this.redisLock.release(key, token)
    }
  }
}
