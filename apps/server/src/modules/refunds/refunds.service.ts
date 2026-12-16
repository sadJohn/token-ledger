import { HttpStatus, Injectable } from '@nestjs/common'
import {
  ErrorCode,
  MessageKey,
  type Paginated,
  type RefundableQuote,
  type RefundListQuery,
  type RefundRequest,
  type RefundResult,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { OrderNoService } from '../order-no/order-no.service.js'
import { AlipayService } from '../payments/alipay.service.js'
import { RedisLockService } from '../redis/redis-lock.service.js'
import type { RefundListItem } from './refunds.repository.js'
import { RefundsRepository } from './refunds.repository.js'

@Injectable()
export class RefundsService {
  constructor(
    private readonly refundsRepository: RefundsRepository,
    private readonly alipayService: AlipayService,
    private readonly orderNoService: OrderNoService,
    private readonly redisLockService: RedisLockService,
  ) {}

  /** 可退额度预览：委托仓储读取订单/商品/钱包与已退金额后按比例换算。 */
  async quote(orderNo: string): Promise<RefundableQuote> {
    return this.refundsRepository.quote(orderNo)
  }

  /** 管理端退款单分页列表。 */
  async list(query: RefundListQuery): Promise<Paginated<RefundListItem>> {
    return this.refundsRepository.listRefunds(query)
  }

  /**
   * 退款编排：幂等查 → 取锁 → 本地预扣（PROCESSING）→ 调渠道 → 确认/回滚。
   * 渠道抛错/超时时不直接判定失败，先用 queryRefund 查渠道实际结果，
   * 只有确认未退款才回滚，避免「钱退了但积分没加回」的资金损失。
   */
  async refund(input: RefundRequest): Promise<RefundResult> {
    // 同一 idempotencyKey 重复提交直接复用首次结果
    const existing = await this.refundsRepository.findByIdempotencyKey(input.idempotencyKey)
    if (existing) {
      return existing
    }

    const refundNo = await this.orderNoService.next('RF')

    // 同一订单的退款串行化，避免并发读到过期的可退额度；抢不到锁即拒绝
    const lockKey = `lock:refund:${input.orderNo}`
    const token = await this.redisLockService.acquireWithRetry(lockKey, {
      ttlMs: 10_000,
      attempts: 1,
      intervalMs: 0,
    })
    if (!token) {
      throw new BusinessException(
        ErrorCode.RefundStatusInvalid,
        MessageKey.RefundStatusInvalid,
        { orderNo: input.orderNo },
        HttpStatus.CONFLICT,
      )
    }

    try {
      // 先在单事务内落 PROCESSING 退款单并扣积分 / 回退订阅，再调渠道
      await this.refundsRepository.beginRefund({
        orderNo: input.orderNo,
        refundAmountCents: input.refundAmountCents,
        reason: input.reason,
        idempotencyKey: input.idempotencyKey,
        refundNo,
      })

      let channelSucceeded = false
      try {
        const result = await this.alipayService.refundTrade({
          orderNo: input.orderNo,
          refundNo,
          refundAmountCents: input.refundAmountCents,
        })
        channelSucceeded = result.code === '10000'
      } catch {
        // 渠道抛错/超时：不能直接判定失败，先查单确认渠道实际结果
        try {
          const query = await this.alipayService.queryRefund({
            orderNo: input.orderNo,
            refundNo,
          })
          channelSucceeded = query.refundStatus === 'REFUND_SUCCESS'
        } catch {
          channelSucceeded = false
        }
      }

      if (channelSucceeded) {
        return this.refundsRepository.finishRefund({ refundNo })
      }

      // 确认渠道未退款：回滚本地扣减、退款单置 FAILED，向上抛 502
      await this.refundsRepository.failAndRollback(refundNo)
      throw new BusinessException(
        ErrorCode.RefundChannelFailed,
        MessageKey.RefundChannelFailed,
        { refundNo },
        HttpStatus.BAD_GATEWAY,
      )
    } finally {
      await this.redisLockService.release(lockKey, token)
    }
  }
}
