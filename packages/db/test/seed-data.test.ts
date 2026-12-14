import { describe, expect, it } from 'vitest'
import { seedProducts } from '../src/seed-data.js'

describe('seedProducts', () => {
  it('包含 1 个算力点卡与 1 个订阅商品', () => {
    expect(seedProducts.map((item) => item.type).sort()).toEqual(['POINT_PACK', 'SUBSCRIPTION'])
  })
  it('点卡 1000 分兑 1000 积分，订阅 3000 分得 30 天', () => {
    const pack = seedProducts.find((item) => item.type === 'POINT_PACK')
    const sub = seedProducts.find((item) => item.type === 'SUBSCRIPTION')
    expect(pack).toMatchObject({ priceCents: 1000, pointsAmount: 1000, durationDays: 0 })
    expect(sub).toMatchObject({ priceCents: 3000, pointsAmount: 0, durationDays: 30 })
  })
  it('ID 固定且唯一，均为合法 uuid v7', () => {
    const ids = seedProducts.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids)
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})
