import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db, pool } from '../src/index.js'
import { users, wallets, walletTransactions } from '../src/schema/index.js'

const userId = 'test-user'
const refNo = 'TL20261213173005000123'

beforeAll(async () => {
  // 固定夹具数据，保证重复执行时结果一致
  await db.delete(walletTransactions).where(eq(walletTransactions.userId, userId))
  await db.delete(wallets).where(eq(wallets.userId, userId))
  await db.delete(users).where(eq(users.id, userId))
  await db.insert(users).values({ id: userId, name: 'Test User', email: 'test-user@test.local' })
})

afterAll(async () => {
  await pool.end()
})

describe('wallet schema', () => {
  it('钱包插入后余额与版本号使用数据库默认值', async () => {
    const [wallet] = await db.insert(wallets).values({ userId }).returning()

    expect(wallet?.balance).toBe(0)
    expect(wallet?.version).toBe(1)
    expect(wallet?.subscriptionExpiresAt).toBeNull()
  })

  it('同一 (user_id, type, ref_no) 的重复入账被唯一约束拦截', async () => {
    await db.insert(walletTransactions).values({
      id: randomUUID(),
      userId,
      type: 'RECHARGE',
      amount: 100,
      balanceBefore: 0,
      balanceAfter: 100,
      refNo,
    })

    // 断言 PostgreSQL 唯一约束错误码（drizzle 1.0 会包一层 DrizzleQueryError，原始错误在 cause 上）
    await expect(
      db.insert(walletTransactions).values({
        id: randomUUID(),
        userId,
        type: 'RECHARGE',
        amount: 100,
        balanceBefore: 100,
        balanceAfter: 200,
        refNo,
      }),
    ).rejects.toMatchObject({ cause: { code: '23505' } })
  })
})
