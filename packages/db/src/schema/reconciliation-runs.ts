import { integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { reconciliationStatusEnum } from './enums.js'

// 对账批次表 reconciliation_runs：每个账单日期一条，记录本次对账的统计结果
export const reconciliationRuns = pgTable('reconciliation_runs', {
  // 主键，应用层用 uuidv7 生成后写入
  id: uuid('id').primaryKey(),
  // 账单日期（YYYY-MM-DD），同一天只允许一条批次
  billDate: text('bill_date').notNull().unique(),
  // 对账状态：执行中 / 对账成功 / 对账失败
  status: reconciliationStatusEnum('status').notNull().default('RUNNING'),
  // 渠道账单条数
  billEntryCount: integer('bill_entry_count').notNull().default(0),
  // 本地成功支付记录条数
  localRecordCount: integer('local_record_count').notNull().default(0),
  // 识别出的差异条数
  discrepancyCount: integer('discrepancy_count').notNull().default(0),
  // 创建时间（UTC）
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  // 更新时间（UTC），应用层写入时自动刷新
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})
