import { randomUUID } from 'node:crypto'
import {
  db,
  orders,
  paymentRecords,
  products,
  refundRecords,
  users,
  wallets,
  walletTransactions,
} from '@repo/db'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'

export type OrderStatus = (typeof orders.$inferSelect)['status']
export type LedgerType = (typeof walletTransactions.$inferSelect)['type']
export type ProductRow = typeof products.$inferSelect
export type PaymentRecordRow = typeof paymentRecords.$inferSelect

/** 夹具统一从 users 起步：失败时外键约束会直接暴露遗漏的清理顺序。 */
export async function createUser(prefix: string): Promise<string> {
  const id = `${prefix}-${randomUUID()}`
  await db.insert(users).values({ id, name: `集成测试 ${id}`, email: `${id}@test.local` })
  return id
}

export async function createProduct(overrides: Partial<ProductRow> = {}): Promise<ProductRow> {
  const [row] = await db
    .insert(products)
    .values({
      id: randomUUID(),
      nameKey: 'product.test.point_pack',
      type: 'POINT_PACK',
      priceCents: 1000,
      pointsAmount: 1000,
      durationDays: 0,
      isActive: true,
      ...overrides,
    })
    .returning()

  if (!row) {
    throw new Error('商品插入后未返回数据')
  }
  return row
}

export interface CreateOrderFixtureInput {
  userId: string
  productId: string
  orderNo: string
  amountCents?: number
  status?: OrderStatus
  expiredAt?: Date
}

export async function createOrder(input: CreateOrderFixtureInput): Promise<void> {
  await db.insert(orders).values({
    id: uuidv7(),
    orderNo: input.orderNo,
    userId: input.userId,
    productId: input.productId,
    amountCents: input.amountCents ?? 1000,
    status: input.status ?? 'PENDING',
    expiredAt: input.expiredAt ?? new Date(Date.now() + 15 * 60 * 1000),
  })
}

export async function createInitPayment(
  orderNo: string,
  amountCents: number,
  options: { outTradeNo?: string; status?: PaymentRecordRow['status'] } = {},
): Promise<void> {
  await db.insert(paymentRecords).values({
    id: uuidv7(),
    orderNo,
    channel: 'ALIPAY_SANDBOX',
    outTradeNo: options.outTradeNo ?? orderNo,
    amountCents,
    status: options.status ?? 'INIT',
  })
}

/** 直接给钱包播种余额，并写入等额的 RECHARGE 账本，保证余额不变量从一开始就成立。 */
export async function seedWalletBalance(
  userId: string,
  points: number,
  options: { subscriptionExpiresAt?: Date } = {},
): Promise<void> {
  await db.insert(wallets).values({
    userId,
    balance: points,
    subscriptionExpiresAt: options.subscriptionExpiresAt ?? null,
  })
  await db.insert(walletTransactions).values({
    id: uuidv7(),
    userId,
    type: 'RECHARGE',
    amount: points,
    balanceBefore: 0,
    balanceAfter: points,
    refNo: `seed-${randomUUID()}`,
  })
}

export interface CleanupScope {
  userId?: string
  productId?: string
  orderNos?: string[]
}

/** 按外键依赖反序清理：账本 → 退款单 → 支付流水 → 订单 → 钱包 → 商品 → 用户。 */
export async function cleanup(scope: CleanupScope): Promise<void> {
  const orderNos = scope.orderNos ?? []

  if (scope.userId) {
    await db.delete(walletTransactions).where(eq(walletTransactions.userId, scope.userId))
  }
  if (orderNos.length > 0) {
    await db.delete(refundRecords).where(inArray(refundRecords.orderNo, orderNos))
    await db.delete(paymentRecords).where(inArray(paymentRecords.orderNo, orderNos))
    await db.delete(orders).where(inArray(orders.orderNo, orderNos))
  }
  if (scope.userId) {
    await db.delete(wallets).where(eq(wallets.userId, scope.userId))
    await db.delete(users).where(eq(users.id, scope.userId))
  }
  if (scope.productId) {
    await db.delete(products).where(eq(products.id, scope.productId))
  }
}

export async function readWalletBalance(userId: string): Promise<number> {
  const rows = await db
    .select({ balance: wallets.balance })
    .from(wallets)
    .where(eq(wallets.userId, userId))
    .limit(1)
  return rows[0]?.balance ?? 0
}

export async function countLedger(userId: string, type: LedgerType): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(walletTransactions)
    .where(and(eq(walletTransactions.userId, userId), eq(walletTransactions.type, type)))
  return Number(row?.total ?? 0)
}

/** 账本金额之和，用于校验 wallets.balance === SUM(wallet_transactions.amount)。 */
export async function sumLedger(userId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${walletTransactions.amount}), 0)::int` })
    .from(walletTransactions)
    .where(eq(walletTransactions.userId, userId))
  return Number(row?.total ?? 0)
}

export async function readOrderStatus(orderNo: string): Promise<OrderStatus | null> {
  const rows = await db
    .select({ status: orders.status })
    .from(orders)
    .where(eq(orders.orderNo, orderNo))
    .limit(1)
  return rows[0]?.status ?? null
}

export async function readPaymentRecord(orderNo: string): Promise<PaymentRecordRow | null> {
  const rows = await db
    .select()
    .from(paymentRecords)
    .where(eq(paymentRecords.orderNo, orderNo))
    .limit(1)
  return rows[0] ?? null
}

/** 读取钱包订阅到期时间，用于校验订阅退款回退天数。 */
export async function readSubscriptionExpiresAt(userId: string): Promise<Date | null> {
  const rows = await db
    .select({ subscriptionExpiresAt: wallets.subscriptionExpiresAt })
    .from(wallets)
    .where(eq(wallets.userId, userId))
    .limit(1)
  return rows[0]?.subscriptionExpiresAt ?? null
}

/** 直接落一条指定状态的退款单，用于构造进行中退款等边界场景。 */
export async function createRefundRecord(
  orderNo: string,
  options: { status?: 'PROCESSING' | 'SUCCESS' | 'FAILED'; idempotencyKey?: string } = {},
): Promise<string> {
  const refundNo = `RF-IT-${randomUUID()}`
  await db.insert(refundRecords).values({
    id: uuidv7(),
    orderNo,
    refundNo,
    idempotencyKey: options.idempotencyKey ?? `idem-${randomUUID()}`,
    refundAmountCents: 400,
    status: options.status ?? 'PROCESSING',
  })
  return refundNo
}

/** 统计某订单的退款单数量，用于校验幂等只落一条。 */
export async function countRefundRecords(orderNo: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(refundRecords)
    .where(eq(refundRecords.orderNo, orderNo))
  return Number(row?.total ?? 0)
}
