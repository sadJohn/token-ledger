import { HttpStatus, Injectable } from '@nestjs/common'
import {
  db,
  orders,
  paymentRecords,
  products,
  refundRecords,
  wallets,
  walletTransactions,
} from '@repo/db'
import {
  calcPointsToDeduct,
  calcRefundableAmountCents,
  calcRollbackDays,
  ErrorCode,
  MessageKey,
  type Paginated,
  type ProductType,
  paginate,
  type RefundableQuote,
  type RefundListQuery,
  type RefundResult,
  type RefundStatus,
  toOffsetPagination,
} from '@repo/shared'
import Big from 'big.js'
import dayjs from 'dayjs'
import { and, desc, eq, sql } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { BusinessException } from '../../common/exceptions/business.exception.js'

/** 事务或连接均可执行只读查询，用于复用「已退金额」聚合。 */
type ReadExecutor = Pick<typeof db, 'select'>

export interface RefundPlanInput {
  productType: ProductType
  amountCents: number
  refundedAmountCents: number
  pointsAmount: number
  balance: number
  durationDays: number
  expiresAt: Date | null
  refundAmountCents: number
  now: Date
}

export type RefundPlan =
  | { ok: true; deductedPoints: number; rollbackDays: number }
  | { ok: false; reason: 'EXCEEDS'; refundableAmountCents: number }
  | { ok: false; reason: 'INSUFFICIENT_POINTS'; requiredPoints: number }

/**
 * 退款可行性决策（纯函数，便于单测）：
 * 先校验不超过可退额度，再校验余额足以扣回积分，最后折算订阅需回退的天数。
 */
export function planRefund(input: RefundPlanInput): RefundPlan {
  const refundableAmountCents = calcRefundableAmountCents({
    productType: input.productType,
    amountCents: input.amountCents,
    refundedAmountCents: input.refundedAmountCents,
    durationDays: input.durationDays,
    expiresAt: input.expiresAt,
    now: input.now,
  })

  if (input.refundAmountCents > refundableAmountCents) {
    return { ok: false, reason: 'EXCEEDS', refundableAmountCents }
  }

  const deductedPoints = calcPointsToDeduct({
    refundAmountCents: input.refundAmountCents,
    amountCents: input.amountCents,
    pointsAmount: input.pointsAmount,
  })

  if (deductedPoints > input.balance) {
    return { ok: false, reason: 'INSUFFICIENT_POINTS', requiredPoints: deductedPoints }
  }

  const rollbackDays =
    input.productType === 'SUBSCRIPTION'
      ? calcRollbackDays({
          refundAmountCents: input.refundAmountCents,
          amountCents: input.amountCents,
          durationDays: input.durationDays,
        })
      : 0

  return { ok: true, deductedPoints, rollbackDays }
}

export interface BeginRefundInput {
  orderNo: string
  refundAmountCents: number
  reason: string
  idempotencyKey: string
  refundNo: string
}

export type BeginRefundOutcome = {
  kind: 'processing'
  deductedPoints: number
  rollbackDays: number
  /** 渠道侧商户交易号，取自成功支付流水，不假设与订单号相等。 */
  outTradeNo: string
}

export interface FinishRefundInput {
  refundNo: string
}

/** 管理端退款单列表项：时间字段统一转 ISO 字符串供前端直接渲染。 */
export interface RefundListItem {
  refundNo: string
  orderNo: string
  refundAmountCents: number
  status: RefundStatus
  reason: string | null
  createdAt: string
}

/** 累计成功退款金额（分），用 big.js 求和避免金额浮点累加误差。 */
async function sumSucceededRefunds(executor: ReadExecutor, orderNo: string): Promise<number> {
  const rows = await executor
    .select({ amount: refundRecords.refundAmountCents })
    .from(refundRecords)
    .where(and(eq(refundRecords.orderNo, orderNo), eq(refundRecords.status, 'SUCCESS')))

  return rows.reduce((total, row) => total.plus(row.amount), new Big(0)).toNumber()
}

async function findOrderForUpdate(
  executor: ReadExecutor,
  orderNo: string,
): Promise<typeof orders.$inferSelect | null> {
  const [order] = await executor
    .select()
    .from(orders)
    .where(eq(orders.orderNo, orderNo))
    .for('update')
  return order ?? null
}

@Injectable()
export class RefundsRepository {
  /** 退款预览：订单金额、已退金额、商品配置与钱包余额共同决定可退额度与需扣积分。 */
  async quote(orderNo: string): Promise<RefundableQuote> {
    const [order] = await db.select().from(orders).where(eq(orders.orderNo, orderNo)).limit(1)
    if (!order) {
      throw new BusinessException(
        ErrorCode.OrderNotFound,
        MessageKey.OrderNotFound,
        undefined,
        HttpStatus.NOT_FOUND,
      )
    }

    const [product] = await db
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

    const [wallet] = await db
      .select()
      .from(wallets)
      .where(eq(wallets.userId, order.userId))
      .limit(1)
    const now = new Date()
    const refundedAmountCents = await sumSucceededRefunds(db, orderNo)
    const expiresAt = wallet?.subscriptionExpiresAt ?? null
    const refundableAmountCents = calcRefundableAmountCents({
      productType: product.type,
      amountCents: order.amountCents,
      refundedAmountCents,
      durationDays: product.durationDays,
      expiresAt,
      now,
    })

    return {
      orderNo,
      productType: product.type,
      refundedAmountCents,
      refundableAmountCents,
      pointsBalance: wallet?.balance ?? 0,
      requiredPoints: calcPointsToDeduct({
        refundAmountCents: refundableAmountCents,
        amountCents: order.amountCents,
        pointsAmount: product.pointsAmount,
      }),
      subscriptionExpiresAt: expiresAt ? expiresAt.toISOString() : null,
    }
  }

  /**
   * 落地退款单并预扣积分 / 回退订阅天数。
   * 加锁顺序固定为「订单 → 钱包」，与支付入账一致避免 AB-BA 死锁；
   * 扣减先于渠道调用，渠道失败时由 failAndRollback 补偿。
   */
  async beginRefund(input: BeginRefundInput): Promise<BeginRefundOutcome> {
    return db.transaction(async (tx) => {
      const order = await findOrderForUpdate(tx, input.orderNo)
      if (!order) {
        throw new BusinessException(
          ErrorCode.OrderNotFound,
          MessageKey.OrderNotFound,
          undefined,
          HttpStatus.NOT_FOUND,
        )
      }

      if (order.status !== 'PAID' && order.status !== 'PARTIALLY_REFUNDED') {
        throw new BusinessException(
          ErrorCode.RefundStatusInvalid,
          MessageKey.RefundStatusInvalid,
          { orderNo: order.orderNo, status: order.status },
          HttpStatus.CONFLICT,
        )
      }

      // 存在未完结的 PROCESSING 退款单时拒绝新请求：即使分布式锁因渠道耗时过长提前过期，
      // 也能在订单行锁串行化的前提下从数据层堵住并发退款窗口
      const [processing] = await tx
        .select({ id: refundRecords.id })
        .from(refundRecords)
        .where(
          and(eq(refundRecords.orderNo, order.orderNo), eq(refundRecords.status, 'PROCESSING')),
        )
        .limit(1)
      if (processing) {
        throw new BusinessException(
          ErrorCode.RefundStatusInvalid,
          MessageKey.RefundStatusInvalid,
          { orderNo: order.orderNo },
          HttpStatus.CONFLICT,
        )
      }

      // 渠道退款按支付流水记录的商户交易号定位原交易，不默认 out_trade_no === order_no
      const [payment] = await tx
        .select({ outTradeNo: paymentRecords.outTradeNo })
        .from(paymentRecords)
        .where(and(eq(paymentRecords.orderNo, order.orderNo), eq(paymentRecords.status, 'SUCCESS')))
        .limit(1)
      if (!payment) {
        throw new Error('已支付订单缺少成功支付流水')
      }

      // 已退金额必须在订单行锁内聚合，避免并发退款读到过期额度（TOCTOU）
      const refundedAmountCents = await sumSucceededRefunds(tx, order.orderNo)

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

      // 钱包首次参与退款时惰性建户，随后 FOR UPDATE 串行化同一用户的退款扣减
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
      const plan = planRefund({
        productType: product.type,
        amountCents: order.amountCents,
        refundedAmountCents,
        pointsAmount: product.pointsAmount,
        balance: wallet.balance,
        durationDays: product.durationDays,
        expiresAt: wallet.subscriptionExpiresAt,
        refundAmountCents: input.refundAmountCents,
        now,
      })

      if (!plan.ok) {
        if (plan.reason === 'EXCEEDS') {
          throw new BusinessException(
            ErrorCode.RefundExceedsRefundable,
            MessageKey.RefundExceedsRefundable,
            { refundable: plan.refundableAmountCents, requested: input.refundAmountCents },
            HttpStatus.CONFLICT,
          )
        }

        throw new BusinessException(
          ErrorCode.InsufficientBalance,
          MessageKey.InsufficientBalance,
          { required: plan.requiredPoints },
          HttpStatus.CONFLICT,
        )
      }

      await tx.insert(refundRecords).values({
        id: uuidv7(),
        orderNo: order.orderNo,
        refundNo: input.refundNo,
        idempotencyKey: input.idempotencyKey,
        refundAmountCents: input.refundAmountCents,
        status: 'PROCESSING',
        reason: input.reason,
      })

      const balanceBefore = wallet.balance
      const balanceAfter = new Big(balanceBefore).minus(plan.deductedPoints).toNumber()

      // 订阅单按退款比例回退到期时间，且不允许回退到当前时间之前
      let subscriptionExpiresAt = wallet.subscriptionExpiresAt
      if (
        product.type === 'SUBSCRIPTION' &&
        plan.rollbackDays > 0 &&
        wallet.subscriptionExpiresAt
      ) {
        const rolledBack = dayjs(wallet.subscriptionExpiresAt)
          .subtract(plan.rollbackDays, 'day')
          .toDate()
        subscriptionExpiresAt = rolledBack.getTime() > now.getTime() ? rolledBack : now
      }

      await tx
        .update(wallets)
        .set({ balance: balanceAfter, subscriptionExpiresAt, version: wallet.version + 1 })
        .where(eq(wallets.userId, order.userId))

      if (plan.deductedPoints > 0) {
        await tx.insert(walletTransactions).values({
          id: uuidv7(),
          userId: order.userId,
          type: 'REFUND_DEDUCT',
          amount: -plan.deductedPoints,
          balanceBefore,
          balanceAfter,
          refNo: input.refundNo,
        })
      }

      return {
        kind: 'processing' as const,
        deductedPoints: plan.deductedPoints,
        rollbackDays: plan.rollbackDays,
        outTradeNo: payment.outTradeNo,
      }
    })
  }

  /** 渠道退款成功后把退款单置为 SUCCESS，并按累计成功金额推进订单状态。 */
  async finishRefund(input: FinishRefundInput): Promise<RefundResult> {
    return db.transaction(async (tx) => {
      // 退款单行锁先于订单行锁，避免与 failAndRollback 并发时读到过期状态后互相覆盖
      const [refund] = await tx
        .select()
        .from(refundRecords)
        .where(eq(refundRecords.refundNo, input.refundNo))
        .limit(1)
        .for('update')
      if (!refund) {
        throw new BusinessException(
          ErrorCode.RefundNotFound,
          MessageKey.RefundNotFound,
          undefined,
          HttpStatus.NOT_FOUND,
        )
      }

      const order = await findOrderForUpdate(tx, refund.orderNo)
      if (!order) {
        throw new BusinessException(
          ErrorCode.OrderNotFound,
          MessageKey.OrderNotFound,
          undefined,
          HttpStatus.NOT_FOUND,
        )
      }

      // 只有 PROCESSING 退款单可以落 SUCCESS，防止重复确认或覆盖已失败退款单
      if (refund.status !== 'PROCESSING') {
        throw new BusinessException(
          ErrorCode.RefundStatusInvalid,
          MessageKey.RefundStatusInvalid,
          { refundNo: refund.refundNo },
          HttpStatus.CONFLICT,
        )
      }

      await tx
        .update(refundRecords)
        .set({ status: 'SUCCESS', updatedAt: new Date() })
        .where(eq(refundRecords.id, refund.id))

      // 累计成功额必须包含本次刚刚置为 SUCCESS 的退款单
      const totalRefunded = await sumSucceededRefunds(tx, order.orderNo)
      const orderStatus = totalRefunded >= order.amountCents ? 'REFUNDED' : 'PARTIALLY_REFUNDED'
      await tx.update(orders).set({ status: orderStatus }).where(eq(orders.id, order.id))

      const [deduct] = await tx
        .select()
        .from(walletTransactions)
        .where(
          and(
            eq(walletTransactions.type, 'REFUND_DEDUCT'),
            eq(walletTransactions.refNo, refund.refundNo),
          ),
        )
        .limit(1)
      const [wallet] = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.userId, order.userId))
        .limit(1)

      return {
        refundNo: refund.refundNo,
        orderNo: order.orderNo,
        refundAmountCents: refund.refundAmountCents,
        status: 'SUCCESS' as const,
        orderStatus,
        deductedPoints: deduct ? Math.abs(deduct.amount) : 0,
        subscriptionExpiresAt: wallet?.subscriptionExpiresAt
          ? wallet.subscriptionExpiresAt.toISOString()
          : null,
      }
    })
  }

  /** 渠道退款失败时的补偿：加回已扣积分、还原订阅天数，并把退款单置为 FAILED。 */
  async failAndRollback(refundNo: string): Promise<void> {
    await db.transaction(async (tx) => {
      // 与 finishRefund 保持「退款单 → 订单 → 钱包」统一加锁顺序，避免死锁与过期状态覆盖
      const [refund] = await tx
        .select()
        .from(refundRecords)
        .where(eq(refundRecords.refundNo, refundNo))
        .limit(1)
        .for('update')
      if (!refund) {
        throw new BusinessException(
          ErrorCode.RefundNotFound,
          MessageKey.RefundNotFound,
          undefined,
          HttpStatus.NOT_FOUND,
        )
      }

      const order = await findOrderForUpdate(tx, refund.orderNo)
      if (!order) {
        throw new BusinessException(
          ErrorCode.OrderNotFound,
          MessageKey.OrderNotFound,
          undefined,
          HttpStatus.NOT_FOUND,
        )
      }

      // 已 SUCCESS 的退款单绝不能再回滚积分与订阅，只允许 PROCESSING 状态流转
      if (refund.status !== 'PROCESSING') {
        throw new BusinessException(
          ErrorCode.RefundStatusInvalid,
          MessageKey.RefundStatusInvalid,
          { refundNo: refund.refundNo },
          HttpStatus.CONFLICT,
        )
      }

      const [wallet] = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.userId, order.userId))
        .for('update')
      if (!wallet) {
        throw new Error('退款回滚时钱包不存在')
      }

      const [deduct] = await tx
        .select()
        .from(walletTransactions)
        .where(
          and(eq(walletTransactions.type, 'REFUND_DEDUCT'), eq(walletTransactions.refNo, refundNo)),
        )
        .limit(1)
      const pointsToRestore = deduct ? Math.abs(deduct.amount) : 0

      const balanceBefore = wallet.balance
      const balanceAfter = new Big(balanceBefore).plus(pointsToRestore).toNumber()

      const [product] = await tx
        .select()
        .from(products)
        .where(eq(products.id, order.productId))
        .limit(1)

      let subscriptionExpiresAt = wallet.subscriptionExpiresAt
      if (
        product?.type === 'SUBSCRIPTION' &&
        product.durationDays > 0 &&
        wallet.subscriptionExpiresAt
      ) {
        const rollbackDays = calcRollbackDays({
          refundAmountCents: refund.refundAmountCents,
          amountCents: order.amountCents,
          durationDays: product.durationDays,
        })
        if (rollbackDays > 0) {
          subscriptionExpiresAt = dayjs(wallet.subscriptionExpiresAt)
            .add(rollbackDays, 'day')
            .toDate()
        }
      }

      await tx
        .update(wallets)
        .set({ balance: balanceAfter, subscriptionExpiresAt, version: wallet.version + 1 })
        .where(eq(wallets.userId, order.userId))

      if (pointsToRestore > 0) {
        await tx.insert(walletTransactions).values({
          id: uuidv7(),
          userId: order.userId,
          type: 'ADMIN_ADJUST',
          amount: pointsToRestore,
          balanceBefore,
          balanceAfter,
          refNo: `${refundNo}:rollback`,
        })
      }

      await tx
        .update(refundRecords)
        .set({ status: 'FAILED', updatedAt: new Date() })
        .where(eq(refundRecords.id, refund.id))
    })
  }

  /** 按幂等键回查退款结果，重复提交直接复用首次结果。 */
  async findByIdempotencyKey(key: string): Promise<RefundResult | null> {
    const [refund] = await db
      .select()
      .from(refundRecords)
      .where(eq(refundRecords.idempotencyKey, key))
      .limit(1)
    if (!refund) {
      return null
    }

    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.orderNo, refund.orderNo))
      .limit(1)
    if (!order) {
      throw new BusinessException(
        ErrorCode.OrderNotFound,
        MessageKey.OrderNotFound,
        undefined,
        HttpStatus.NOT_FOUND,
      )
    }

    const [deduct] = await db
      .select()
      .from(walletTransactions)
      .where(
        and(
          eq(walletTransactions.type, 'REFUND_DEDUCT'),
          eq(walletTransactions.refNo, refund.refundNo),
        ),
      )
      .limit(1)
    const [wallet] = await db
      .select()
      .from(wallets)
      .where(eq(wallets.userId, order.userId))
      .limit(1)

    return {
      refundNo: refund.refundNo,
      orderNo: order.orderNo,
      refundAmountCents: refund.refundAmountCents,
      status: refund.status as RefundStatus,
      orderStatus: order.status,
      deductedPoints: deduct ? Math.abs(deduct.amount) : 0,
      subscriptionExpiresAt: wallet?.subscriptionExpiresAt
        ? wallet.subscriptionExpiresAt.toISOString()
        : null,
    }
  }

  /** 管理端退款单分页查询：按创建时间倒序，orderNo 为精确匹配过滤条件。 */
  async listRefunds(query: RefundListQuery): Promise<Paginated<RefundListItem>> {
    const { limit, offset } = toOffsetPagination(query)
    const where = query.orderNo ? eq(refundRecords.orderNo, query.orderNo) : undefined

    const [countRow] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(refundRecords)
      .where(where)
    const total = Number(countRow?.total ?? 0)

    const rows = await db
      .select({
        refundNo: refundRecords.refundNo,
        orderNo: refundRecords.orderNo,
        refundAmountCents: refundRecords.refundAmountCents,
        status: refundRecords.status,
        reason: refundRecords.reason,
        createdAt: refundRecords.createdAt,
      })
      .from(refundRecords)
      .where(where)
      .orderBy(desc(refundRecords.createdAt))
      .limit(limit)
      .offset(offset)

    return paginate(
      rows.map((row) => ({
        refundNo: row.refundNo,
        orderNo: row.orderNo,
        refundAmountCents: row.refundAmountCents,
        status: row.status as RefundStatus,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
      query,
    )
  }
}
