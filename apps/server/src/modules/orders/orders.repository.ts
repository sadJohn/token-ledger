import { Injectable } from '@nestjs/common'
import { db, orders, products } from '@repo/db'
import { eq } from 'drizzle-orm'

export type OrderEntity = typeof orders.$inferSelect
export type NewOrderRow = typeof orders.$inferInsert

/** 订单 + 商品名称 Key：订单表只存商品主键，对外展示需要联表取名称。 */
export interface OrderWithProduct {
  order: OrderEntity
  productNameKey: string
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
}
