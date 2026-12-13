import { sql } from 'drizzle-orm'
import { bigint, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { orderStatusEnum } from './enums.js'
import { products } from './products.js'
import { users } from './users.js'

// 业务订单表 orders：记录下单、支付状态与应付金额
export const orders = pgTable('orders', {
  // 主键，应用层用 uuidv7 生成后写入
  id: uuid('id').primaryKey(),
  // 对外业务订单号（TL + 时间戳 + 日序列），全局唯一，不暴露主键
  orderNo: text('order_no').notNull().unique(),
  // 下单用户，外键 -> users.id
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  // 购买的商品，外键 -> products.id（spec 3.2 写 INT，与 3.1 UUID 主键冲突，统一以 UUID 为准）
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  // 订单应付金额，单位：分（整数，禁止浮点）
  amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
  // 订单状态，默认待支付
  status: orderStatusEnum('status').notNull().default('PENDING'),
  // 订单过期时间，默认创建后 15 分钟
  expiredAt: timestamp('expired_at', { withTimezone: true })
    .notNull()
    .default(sql`now() + interval '15 minutes'`),
  // 实际支付成功时间，未支付时为空
  paidAt: timestamp('paid_at', { withTimezone: true }),
  // 创建时间（UTC）
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  // 更新时间（UTC），应用层写入时自动刷新
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})
