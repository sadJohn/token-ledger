import { bigint, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { users } from './users.js'

// 用户钱包账户表 wallets：余额、会员到期时间与变更版本号
export const wallets = pgTable('wallets', {
  // 主键兼外键 -> users.id，一个用户一个钱包
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id),
  // 当前可用算力积分余额，默认 0
  balance: bigint('balance', { mode: 'number' }).notNull().default(0),
  // 订阅会员到期时间，非会员为空
  subscriptionExpiresAt: timestamp('subscription_expires_at', { withTimezone: true }),
  // 变更版本号，每次余额或会员变更时自增；仅用于审计/事件排序，并发控制依赖事务行锁，不参与 CAS 判断
  version: integer('version').notNull().default(1),
  // 更新时间（UTC），应用层写入时自动刷新
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})
