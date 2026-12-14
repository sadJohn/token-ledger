import type { products } from './schema/products.js'

export type NewProduct = typeof products.$inferInsert

/**
 * 商品目录初始数据。ID 固定为 uuid v7 形态常量，保证 seed 可重复执行且幂等
 * （onConflictDoUpdate 依赖固定主键定位记录）。
 */
export const seedProducts: NewProduct[] = [
  {
    id: '0192f4c2-0000-7000-8000-000000000001',
    nameKey: 'products.point_pack_1000.name',
    type: 'POINT_PACK',
    priceCents: 1000,
    pointsAmount: 1000,
    durationDays: 0,
    isActive: true,
  },
  {
    id: '0192f4c2-0000-7000-8000-000000000002',
    nameKey: 'products.subscription_30d.name',
    type: 'SUBSCRIPTION',
    priceCents: 3000,
    pointsAmount: 0,
    durationDays: 30,
    isActive: true,
  },
]
