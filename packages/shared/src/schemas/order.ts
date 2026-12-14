import { z } from 'zod'

/** 订单状态机（spec §3.2）。 */
export const orderStatusSchema = z.enum([
  'PENDING',
  'PAYING',
  'PAID',
  'CLOSED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
])
export type OrderStatus = z.infer<typeof orderStatusSchema>

/** 订单对外 DTO，时间字段一律 ISO 字符串。 */
export const orderSchema = z.object({
  orderNo: z.string(),
  productId: z.uuid(),
  productNameKey: z.string(),
  amountCents: z.number().int().nonnegative(),
  status: orderStatusSchema,
  expiredAt: z.string(),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
})
export type OrderDto = z.infer<typeof orderSchema>

/** 下单入参：前端只能提交商品 ID，金额与单号一律由服务端决定。 */
export const createOrderSchema = z.object({ productId: z.uuid() })
export type CreateOrderInput = z.infer<typeof createOrderSchema>
