import { describe, expect, it } from 'vitest'
import { playgroundRequestSchema } from '../src/schemas/playground.js'
import { consumePointsSchema, walletSchema } from '../src/schemas/wallet.js'

describe('wallet schemas', () => {
  it('余额允许 0，负数被拒绝', () => {
    expect(walletSchema.safeParse({ balance: 0, subscriptionExpiresAt: null }).success).toBe(true)
    expect(walletSchema.safeParse({ balance: -1, subscriptionExpiresAt: null }).success).toBe(false)
  })

  it('扣减点数必须是正整数且不超过 1_000_000', () => {
    expect(consumePointsSchema.safeParse({ points: 10 }).success).toBe(true)
    expect(consumePointsSchema.safeParse({ points: 0 }).success).toBe(false)
    expect(consumePointsSchema.safeParse({ points: 1_000_001 }).success).toBe(false)
  })
})

describe('playground schema', () => {
  it('prompt 不能为空，points 必须为正整数', () => {
    expect(playgroundRequestSchema.safeParse({ prompt: 'hi', points: 10 }).success).toBe(true)
    expect(playgroundRequestSchema.safeParse({ prompt: '', points: 10 }).success).toBe(false)
    expect(playgroundRequestSchema.safeParse({ prompt: 'hi', points: 0 }).success).toBe(false)
  })
})