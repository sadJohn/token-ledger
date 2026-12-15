import { z } from 'zod'
import { orderStatusSchema } from './order.js'
import { paginationQuerySchema } from './pagination.js'
import { productTypeSchema } from './product.js'

/** 退款单状态机：PROCESSING 已扣减待渠道确认，SUCCESS 渠道退款成功，FAILED 渠道失败已补偿。 */
export const refundStatusSchema = z.enum(['PROCESSING', 'SUCCESS', 'FAILED'])
export type RefundStatus = z.infer<typeof refundStatusSchema>

/** 管理员发起退款入参。idempotencyKey 由前端生成，用于重复提交复用首次结果。 */
export const refundRequestSchema = z.object({
  orderNo: z.string().min(1),
  refundAmountCents: z.number().int().positive(),
  reason: z.string().trim().min(1).max(200),
  idempotencyKey: z.string().min(8).max(64),
})
export type RefundRequest = z.infer<typeof refundRequestSchema>

/** 退款结果对外 DTO，时间字段一律 ISO 字符串。 */
export const refundResultSchema = z.object({
  refundNo: z.string(),
  orderNo: z.string(),
  refundAmountCents: z.number().int(),
  status: refundStatusSchema,
  orderStatus: orderStatusSchema,
  deductedPoints: z.number().int().nonnegative(),
  subscriptionExpiresAt: z.string().nullable(),
})
export type RefundResult = z.infer<typeof refundResultSchema>

/** 可退额度预览，管理端退款弹窗用于展示可退金额、需扣积分与当前余额。 */
export const refundableQuoteSchema = z.object({
  orderNo: z.string(),
  productType: productTypeSchema,
  refundedAmountCents: z.number().int().nonnegative(),
  refundableAmountCents: z.number().int().nonnegative(),
  pointsBalance: z.number().int().nonnegative(),
  requiredPoints: z.number().int().nonnegative(),
  subscriptionExpiresAt: z.string().nullable(),
})
export type RefundableQuote = z.infer<typeof refundableQuoteSchema>

/** 管理端退款单分页查询。 */
export const refundListQuerySchema = paginationQuerySchema.extend({
  orderNo: z.string().optional(),
})
export type RefundListQuery = z.infer<typeof refundListQuerySchema>

/** 管理端订单列表分页查询（退款操作的入口列表）。 */
export const adminOrderListQuerySchema = paginationQuerySchema.extend({
  orderNo: z.string().optional(),
  status: orderStatusSchema.optional(),
})
export type AdminOrderListQuery = z.infer<typeof adminOrderListQuerySchema>
