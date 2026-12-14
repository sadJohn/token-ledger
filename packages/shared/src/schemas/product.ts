import { z } from 'zod'

/** 商品类型：算力点卡 / 订阅会员（spec §3.1）。 */
export const productTypeSchema = z.enum(['POINT_PACK', 'SUBSCRIPTION'])
export type ProductType = z.infer<typeof productTypeSchema>

/** 商品对外 DTO，仅暴露售卖所需字段，不含 is_active 与时间戳。 */
export const productSchema = z.object({
  id: z.uuid(),
  nameKey: z.string(),
  type: productTypeSchema,
  priceCents: z.number().int().positive(),
  pointsAmount: z.number().int().nonnegative(),
  durationDays: z.number().int().nonnegative(),
})
export type ProductDto = z.infer<typeof productSchema>
