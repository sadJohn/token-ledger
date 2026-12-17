import { z } from 'zod'
import { paginationQuerySchema } from './pagination.js'

/** 渠道账单行（支付宝 CSV 一行），金额为两位小数的元字符串。 */
export const billEntrySchema = z.object({
  outTradeNo: z.string().min(1),
  tradeNo: z.string().min(1),
  totalAmountYuan: z.string().regex(/^\d+\.\d{2}$/),
  tradeStatus: z.string().min(1),
  paidAt: z.string().nullable(),
})
export type BillEntry = z.infer<typeof billEntrySchema>

/**
 * 对账差异类型：LOCAL_MISSING 本地漏单（渠道有成功、本地无记录），
 * CHANNEL_MISSING 渠道无单（本地成功、账单里没有），AMOUNT_MISMATCH 两侧金额不一致。
 */
export const reconciliationDiscrepancyTypeSchema = z.enum([
  'LOCAL_MISSING',
  'CHANNEL_MISSING',
  'AMOUNT_MISMATCH',
])
export type ReconciliationDiscrepancyType = z.infer<typeof reconciliationDiscrepancyTypeSchema>

/** 对账差异分页查询。 */
export const reconciliationQuerySchema = paginationQuerySchema.extend({
  billDate: z.string().optional(),
  type: reconciliationDiscrepancyTypeSchema.optional(),
})
export type ReconciliationQuery = z.infer<typeof reconciliationQuerySchema>

/** 触发对账入参：账单日期（YYYY-MM-DD），当前仅支持本地模拟账单来源。 */
export const reconciliationRunRequestSchema = z.object({
  billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  source: z.enum(['MOCK']),
  /** 仅 MOCK 来源生效：随机制造差异数据，便于联调对账报表 */
  randomize: z.boolean().optional(),
})
export type ReconciliationRunRequest = z.infer<typeof reconciliationRunRequestSchema>

/** 单次对账执行结果，用于报表页顶部汇总卡片。 */
export const reconciliationRunResultSchema = z.object({
  runId: z.string(),
  billDate: z.string(),
  billEntryCount: z.number().int(),
  localRecordCount: z.number().int(),
  discrepancyCount: z.number().int(),
  byType: z.record(reconciliationDiscrepancyTypeSchema, z.number().int()),
})
export type ReconciliationRunResult = z.infer<typeof reconciliationRunResultSchema>

/** 对账差异明细项，报表页表格与分页接口共用；金额单位为分，缺失侧为 null。 */
export const reconciliationDiscrepancyItemSchema = z.object({
  id: z.string(),
  type: reconciliationDiscrepancyTypeSchema,
  orderNo: z.string(),
  localAmountCents: z.number().int().nullable(),
  channelAmountCents: z.number().int().nullable(),
  tradeNo: z.string().nullable(),
})
export type ReconciliationDiscrepancyItem = z.infer<typeof reconciliationDiscrepancyItemSchema>

/** 对账差异明细报表。金额单位为分，缺失侧为 null。 */
export const reconciliationReportSchema = z.object({
  runId: z.string(),
  billDate: z.string(),
  items: z.array(reconciliationDiscrepancyItemSchema),
})
export type ReconciliationReport = z.infer<typeof reconciliationReportSchema>
