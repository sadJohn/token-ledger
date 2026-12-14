import { describe, expect, it } from 'vitest'
import { createOrderSchema, orderStatusSchema } from '../src/schemas/order.js'

const VALID_PRODUCT_ID = '0190f000-0000-7000-8000-000000000001'

describe('createOrderSchema', () => {
  it('非 UUID 的 productId 校验失败', () => {
    expect(createOrderSchema.safeParse({ productId: 'not-a-uuid' }).success).toBe(false)
  })

  it('合法 UUID 的 productId 校验通过', () => {
    expect(createOrderSchema.safeParse({ productId: VALID_PRODUCT_ID }).success).toBe(true)
  })
})

describe('orderStatusSchema', () => {
  it('PAYING 是合法订单状态', () => {
    expect(orderStatusSchema.safeParse('PAYING').success).toBe(true)
  })

  it('UNKNOWN 不是合法订单状态', () => {
    expect(orderStatusSchema.safeParse('UNKNOWN').success).toBe(false)
  })
})
