import { bigint, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { walletTransactionTypeEnum } from './enums.js'
import { users } from './users.js'

// 钱包资金变动明细表 wallet_transactions：不可篡改的账本，唯一索引兜底防重复入账
export const walletTransactions = pgTable(
  'wallet_transactions',
  {
    // 主键，应用层用 uuidv7 生成后写入
    id: uuid('id').primaryKey(),
    // 所属用户，外键 -> users.id
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    // 变动类型：充值入账 / 算力消耗 / 退款扣回 / 人工调账
    type: walletTransactionTypeEnum('type').notNull(),
    // 变动数量：入账为正数，扣减为负数
    amount: bigint('amount', { mode: 'number' }).notNull(),
    // 变动前余额，用于对账与审计
    balanceBefore: bigint('balance_before', { mode: 'number' }).notNull(),
    // 变动后余额，需满足 balanceBefore + amount = balanceAfter
    balanceAfter: bigint('balance_after', { mode: 'number' }).notNull(),
    // 关联业务单号（如 order_no 或 refund_no）
    refNo: text('ref_no').notNull(),
    // 创建时间（UTC），账本记录不可修改
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // 数据库层兜底防止同一业务单重复入账
  (table) => [uniqueIndex('wallet_tx_user_type_ref_uq').on(table.userId, table.type, table.refNo)],
)
