import { bigint, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { reconciliationRuns } from './reconciliation-runs.js'

// 对账差异表 reconciliation_discrepancies：记录单次对账识别出的每条差异明细
export const reconciliationDiscrepancies = pgTable(
  'reconciliation_discrepancies',
  {
    // 主键，应用层用 uuidv7 生成后写入
    id: uuid('id').primaryKey(),
    // 所属对账批次，外键 -> reconciliation_runs.id
    runId: uuid('run_id')
      .notNull()
      .references(() => reconciliationRuns.id),
    // 差异类型：LOCAL_MISSING 本地漏单 / CHANNEL_MISSING 渠道无单 / AMOUNT_MISMATCH 金额不一致
    // 用 text 而非 pgEnum，类型白名单由应用层 zod 校验，新增类型无需迁移数据库
    type: text('type').notNull(),
    // 关联业务订单号（本地漏单时可能来自渠道账单）
    orderNo: text('order_no').notNull(),
    // 本地记录金额，单位：分；本地无记录时为空
    localAmountCents: bigint('local_amount_cents', { mode: 'number' }),
    // 渠道账单金额，单位：分；渠道无单时为空
    channelAmountCents: bigint('channel_amount_cents', { mode: 'number' }),
    // 渠道交易号（支付宝 trade_no），渠道无单时为空
    tradeNo: text('trade_no'),
    // 创建时间（UTC）
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // 报表按批次 + 类型过滤，联合索引覆盖该查询
  (table) => [index('reconciliation_discrepancies_run_type_idx').on(table.runId, table.type)],
)
