import { Injectable } from '@nestjs/common'
import { db, orders, paymentRecords, products, refundRecords, users } from '@repo/db'
import {
  type AdminOrderListQuery,
  type OrderStatus,
  type Paginated,
  paginate,
  toOffsetPagination,
} from '@repo/shared'
import { and, desc, eq, sql } from 'drizzle-orm'

export type OrderEntity = typeof orders.$inferSelect
export type NewOrderRow = typeof orders.$inferInsert

/** 订单 + 商品名称 Key：订单表只存商品主键，对外展示需要联表取名称。 */
export interface OrderWithProduct {
  order: OrderEntity
  productNameKey: string
}

/** 管理端订单列表项（退款入口）：补充下单邮箱、商品名称 Key 与累计成功退款额。 */
export interface AdminOrderListItem {
  orderNo: string
  userEmail: string
  productNameKey: string
  amountCents: number
  status: OrderStatus
  paidAt: string | null
  createdAt: string
  refundedAmountCents: number
}

@Injectable()
export class OrdersRepository {
  async insert(values: NewOrderRow): Promise<OrderEntity> {
    const [row] = await db.insert(orders).values(values).returning()
    if (!row) {
      throw new Error('订单插入未返回记录')
    }

    return row
  }

  async findWithProductByOrderNo(orderNo: string): Promise<OrderWithProduct | null> {
    const rows = await db
      .select({ order: orders, productNameKey: products.nameKey })
      .from(orders)
      .innerJoin(products, eq(orders.productId, products.id))
      .where(eq(orders.orderNo, orderNo))
      .limit(1)

    return rows[0] ?? null
  }

  /** 按渠道商户交易号反查订单与商品名称 Key：经支付流水映射，不假设 outTradeNo === orderNo。 */
  async findWithProductByOutTradeNo(outTradeNo: string): Promise<OrderWithProduct | null> {
    const rows = await db
      .select({ order: orders, productNameKey: products.nameKey })
      .from(paymentRecords)
      .innerJoin(orders, eq(paymentRecords.orderNo, orders.orderNo))
      .innerJoin(products, eq(orders.productId, products.id))
      .where(eq(paymentRecords.outTradeNo, outTradeNo))
      .limit(1)

    return rows[0] ?? null
  }

  /** 管理端订单分页列表：按创建时间倒序，orderNo / status 为可选精确过滤条件。 */
  async listForAdmin(query: AdminOrderListQuery): Promise<Paginated<AdminOrderListItem>> {
    const { limit, offset } = toOffsetPagination(query)
    const conditions = []
    if (query.orderNo) {
      conditions.push(eq(orders.orderNo, query.orderNo))
    }
    if (query.status) {
      conditions.push(eq(orders.status, query.status))
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined

    const [countRow] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(orders)
      .where(where)

    const rows = await db
      .select({
        orderNo: orders.orderNo,
        userEmail: users.email,
        productNameKey: products.nameKey,
        amountCents: orders.amountCents,
        status: orders.status,
        paidAt: orders.paidAt,
        createdAt: orders.createdAt,
        // 累计成功退款额必须在 SQL 侧聚合，避免把订单的所有退款单拉回内存
        refundedAmountCents: sql<number>`coalesce((
          select sum(${refundRecords.refundAmountCents})
          from ${refundRecords}
          where ${refundRecords.orderNo} = ${orders.orderNo}
            and ${refundRecords.status} = 'SUCCESS'
        ), 0)::int`,
      })
      .from(orders)
      .innerJoin(users, eq(orders.userId, users.id))
      .innerJoin(products, eq(orders.productId, products.id))
      .where(where)
      .orderBy(desc(orders.createdAt))
      .limit(limit)
      .offset(offset)

    return paginate(
      rows.map((row) => ({
        orderNo: row.orderNo,
        userEmail: row.userEmail,
        productNameKey: row.productNameKey,
        amountCents: row.amountCents,
        status: row.status,
        paidAt: row.paidAt ? row.paidAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        refundedAmountCents: Number(row.refundedAmountCents),
      })),
      Number(countRow?.total ?? 0),
      query,
    )
  }
}
