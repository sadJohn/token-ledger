import { bigint, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { paymentChannelEnum, paymentStatusEnum } from './enums.js'
import { orders } from './orders.js'

// 支付渠道流水表 payment_records：对接支付宝等渠道的交易记录与回调原始报文
export const paymentRecords = pgTable('payment_records', {
  // 主键，应用层用 uuidv7 生成后写入
  id: uuid('id').primaryKey(),
  // 关联业务订单号，外键 -> orders.order_no
  orderNo: text('order_no')
    .notNull()
    .references(() => orders.orderNo),
  // 支付渠道：目前仅支付宝沙箱
  channel: paymentChannelEnum('channel').notNull(),
  // 商户侧传给渠道的外部交易号，全局唯一；当前发起支付复用订单号，但读写一律经本表映射，禁止默认等于 order_no
  outTradeNo: text('out_trade_no').notNull().unique(),
  // 渠道系统内部交易流水号，支付成功前为空
  tradeNo: text('trade_no').unique(),
  // 渠道交易金额，单位：分（整数，禁止浮点）
  amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
  // 渠道流水状态，默认初始化
  status: paymentStatusEnum('status').notNull().default('INIT'),
  // 渠道异步回调的完整原始报文，用于排查与审计
  rawNotifyPayload: jsonb('raw_notify_payload'),
  // 创建时间（UTC）
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  // 更新时间（UTC），应用层写入时自动刷新
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})
