import { HttpStatus, Injectable } from '@nestjs/common'
import { db, orders, paymentRecords, products, wallets, walletTransactions } from '@repo/db'
import { ErrorCode, MessageKey } from '@repo/shared'
import Big from 'big.js'
import dayjs from 'dayjs'
import { eq } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import type { OrderEntity } from '../orders/orders.repository.js'

/** 支付成功入账的输入：金额为分，渠道交易号、商户交易号与原始报文用于审计。 */
export interface PaidOrderInput {
  orderNo: string
  /** 渠道侧外部交易号，以支付流水表记录为准，不假设与 orderNo 相等。 */
  outTradeNo: string
  tradeNo: string
  totalAmountCents: number
  rawNotifyPayload: Record<string, unknown> | null
}

/** 入账结果：credited 表示本次真正发放；already_paid 表示重复回调幂等短路。 */
export type ConfirmPaidOutcome =
  | { kind: 'credited'; userId: string; pointsGranted: number }
  | { kind: 'already_paid'; userId: string }

@Injectable()
export class PaymentsRepository {
  /**
   * 首次发起支付时落 INIT 流水并返回商户交易号，重复发起支付保留已有流水与 outTradeNo。
   * out_trade_no 带唯一约束，用 onConflictDoNothing 保证幂等且不覆盖后续回调写入的状态。
   */
  async ensureInitRecord(input: { orderNo: string; amountCents: number }): Promise<string> {
    // 发起支付仍以订单号作为商户交易号，但读写链路统一从支付流水解析，不默认两者相等
    const [inserted] = await db
      .insert(paymentRecords)
      .values({
        id: uuidv7(),
        orderNo: input.orderNo,
        channel: 'ALIPAY_SANDBOX',
        outTradeNo: input.orderNo,
        amountCents: input.amountCents,
        status: 'INIT',
      })
      .onConflictDoNothing()
      .returning({ outTradeNo: paymentRecords.outTradeNo })

    // 首次落库直接由 returning 取回；已存在流水（重复发起支付）时 returning 为空才回查
    if (inserted) {
      return inserted.outTradeNo
    }

    const outTradeNo = await this.findOutTradeNoByOrderNo(input.orderNo)
    if (!outTradeNo) {
      throw new Error('支付流水落库后仍无法读取')
    }
    return outTradeNo
  }

  /** 按业务订单号取已落库的商户交易号，供主动查单、关单与退款调渠道使用。 */
  async findOutTradeNoByOrderNo(orderNo: string): Promise<string | null> {
    const [row] = await db
      .select({ outTradeNo: paymentRecords.outTradeNo })
      .from(paymentRecords)
      .where(eq(paymentRecords.orderNo, orderNo))
      .limit(1)
    return row?.outTradeNo ?? null
  }

  /** 按渠道回传的 out_trade_no 反查业务订单号，回调与结果页解析都走这里。 */
  async findOrderNoByOutTradeNo(outTradeNo: string): Promise<string | null> {
    const [row] = await db
      .select({ orderNo: paymentRecords.orderNo })
      .from(paymentRecords)
      .where(eq(paymentRecords.outTradeNo, outTradeNo))
      .limit(1)
    return row?.orderNo ?? null
  }

  async findByOrderNo(orderNo: string): Promise<OrderEntity | null> {
    const rows = await db.select().from(orders).where(eq(orders.orderNo, orderNo)).limit(1)
    return rows[0] ?? null
  }

  /**
   * 支付成功入账：订单行锁 -> 金额校验 -> 支付流水 -> 钱包行锁 -> 复式记账 -> 订单状态。
   * 全程单事务，任何一步失败都不会留下余额与流水的半成品。
   */
  async applyPaidAndCredit(input: PaidOrderInput): Promise<ConfirmPaidOutcome> {
    return db.transaction(async (tx) => {
      // 先锁订单再锁钱包，固定加锁顺序避免与退款等反向链路死锁
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.orderNo, input.orderNo))
        .for('update')

      if (!order) {
        throw new BusinessException(
          ErrorCode.OrderNotFound,
          MessageKey.OrderNotFound,
          undefined,
          HttpStatus.NOT_FOUND,
        )
      }

      // 金额校验必须在行锁内，防止读取订单后金额被其他事务改动（TOCTOU）
      if (order.amountCents !== input.totalAmountCents) {
        throw new BusinessException(
          ErrorCode.PaymentAmountMismatch,
          MessageKey.PaymentAmountMismatch,
          { expected: order.amountCents, actual: input.totalAmountCents },
          HttpStatus.CONFLICT,
        )
      }

      const [product] = await tx
        .select()
        .from(products)
        .where(eq(products.id, order.productId))
        .limit(1)

      if (!product) {
        throw new BusinessException(
          ErrorCode.ProductNotFound,
          MessageKey.ProductNotFound,
          undefined,
          HttpStatus.NOT_FOUND,
        )
      }

      await tx
        .insert(paymentRecords)
        .values({
          id: uuidv7(),
          orderNo: order.orderNo,
          channel: 'ALIPAY_SANDBOX',
          outTradeNo: input.outTradeNo,
          tradeNo: input.tradeNo,
          amountCents: order.amountCents,
          status: 'SUCCESS',
          rawNotifyPayload: input.rawNotifyPayload,
        })
        .onConflictDoUpdate({
          target: paymentRecords.outTradeNo,
          set: {
            tradeNo: input.tradeNo,
            amountCents: order.amountCents,
            status: 'SUCCESS',
            rawNotifyPayload: input.rawNotifyPayload,
            updatedAt: new Date(),
          },
        })

      // 已支付订单直接幂等短路，绝不重复发放积分
      if (order.status === 'PAID') {
        return { kind: 'already_paid' as const, userId: order.userId }
      }

      // CLOSED 等终态收到延迟成功回调时回滚整个事务，账本零变化，由上层记录人工审核告警
      if (order.status !== 'PENDING' && order.status !== 'PAYING') {
        throw new BusinessException(
          ErrorCode.PaymentStatusNotPayable,
          MessageKey.PaymentStatusNotPayable,
          { orderNo: order.orderNo, status: order.status },
          HttpStatus.CONFLICT,
        )
      }

      // 钱包首次入账时惰性建户；随后 FOR UPDATE 锁住余额行
      await tx.insert(wallets).values({ userId: order.userId }).onConflictDoNothing()
      const [wallet] = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.userId, order.userId))
        .for('update')

      if (!wallet) {
        throw new Error('钱包建户后仍无法读取')
      }

      const now = new Date()
      const points = product.type === 'POINT_PACK' ? product.pointsAmount : 0
      const balanceBefore = wallet.balance
      const balanceAfter = new Big(balanceBefore).plus(points).toNumber()
      const subscriptionExpiresAt =
        product.type === 'SUBSCRIPTION'
          ? dayjs(
              wallet.subscriptionExpiresAt && wallet.subscriptionExpiresAt.getTime() > now.getTime()
                ? wallet.subscriptionExpiresAt
                : now,
            )
              .add(product.durationDays, 'day')
              .toDate()
          : wallet.subscriptionExpiresAt

      await tx
        .update(wallets)
        .set({ balance: balanceAfter, subscriptionExpiresAt, version: wallet.version + 1 })
        .where(eq(wallets.userId, order.userId))

      // 订阅订单不增加积分，但仍写一条 0 值 RECHARGE 作为幂等回执与审计标记
      await tx.insert(walletTransactions).values({
        id: uuidv7(),
        userId: order.userId,
        type: 'RECHARGE',
        amount: points,
        balanceBefore,
        balanceAfter,
        refNo: order.orderNo,
      })

      await tx.update(orders).set({ status: 'PAID', paidAt: now }).where(eq(orders.id, order.id))

      return { kind: 'credited' as const, userId: order.userId, pointsGranted: points }
    })
  }

  /** 已关单后延迟支付的审计落库：只记录渠道成功事实，不改订单与钱包。 */
  async recordChannelSuccess(input: PaidOrderInput): Promise<void> {
    await db
      .insert(paymentRecords)
      .values({
        id: uuidv7(),
        orderNo: input.orderNo,
        channel: 'ALIPAY_SANDBOX',
        outTradeNo: input.outTradeNo,
        tradeNo: input.tradeNo,
        amountCents: input.totalAmountCents,
        status: 'SUCCESS',
        rawNotifyPayload: input.rawNotifyPayload,
      })
      .onConflictDoUpdate({
        target: paymentRecords.outTradeNo,
        set: {
          tradeNo: input.tradeNo,
          amountCents: input.totalAmountCents,
          status: 'SUCCESS',
          rawNotifyPayload: input.rawNotifyPayload,
          updatedAt: new Date(),
        },
      })
  }

  /** 超时关单：仅 PENDING 可关闭，并把 INIT 流水同步为 CLOSED。 */
  async closePendingOrder(orderNo: string): Promise<{ kind: 'closed' } | { kind: 'not_pending' }> {
    return db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.orderNo, orderNo))
        .for('update')

      if (order?.status !== 'PENDING') {
        return { kind: 'not_pending' as const }
      }

      await tx.update(orders).set({ status: 'CLOSED' }).where(eq(orders.id, order.id))
      await tx
        .update(paymentRecords)
        .set({ status: 'CLOSED', updatedAt: new Date() })
        .where(eq(paymentRecords.orderNo, orderNo))

      return { kind: 'closed' as const }
    })
  }
}
