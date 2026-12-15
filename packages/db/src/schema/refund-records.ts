import { bigint, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { refundStatusEnum } from './enums.js'
import { orders } from './orders.js'

// 退款记录表 refund_records：每笔退款单的金额、状态与原因
export const refundRecords = pgTable(
  'refund_records',
  {
    // 主键，应用层用 uuidv7 生成后写入
    id: uuid('id').primaryKey(),
    // 关联业务订单号，外键 -> orders.order_no
    orderNo: text('order_no')
      .notNull()
      .references(() => orders.orderNo),
    // 退款单号（RF + 时间戳 + 日序列），作为 out_request_no 传给渠道，全局唯一
    refundNo: text('refund_no').notNull().unique(),
    // 前端幂等键，重复提交复用同一退款结果
    idempotencyKey: text('idempotency_key').notNull(),
    // 本次退款金额，单位：分（整数，禁止浮点）
    refundAmountCents: bigint('refund_amount_cents', { mode: 'number' }).notNull(),
    // 退款状态，默认处理中
    status: refundStatusEnum('status').notNull().default('PROCESSING'),
    // 退款原因
    reason: text('reason'),
    // 创建时间（UTC）
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // 更新时间（UTC），应用层写入时自动刷新
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  // 幂等兜底：同一 idempotencyKey 只能落一条退款单，重复提交由上层按键回查
  (table) => [uniqueIndex('refund_records_idem_uq').on(table.idempotencyKey)],
)
