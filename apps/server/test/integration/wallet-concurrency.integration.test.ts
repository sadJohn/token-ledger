import { randomUUID } from 'node:crypto'
import { ErrorCode } from '@repo/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { BusinessException } from '../../src/common/exceptions/business.exception.js'
import { WalletRepository } from '../../src/modules/wallet/wallet.repository.js'
import { WalletService } from '../../src/modules/wallet/wallet.service.js'
import {
  cleanup,
  countLedger,
  createUser,
  readWalletBalance,
  seedWalletBalance,
  sumLedger,
} from './fixtures.js'

// 真实 WalletRepository：行锁 + 事务在数据库侧串行化扣减
const walletService = new WalletService(new WalletRepository())

const scope: { userId?: string } = {}

afterEach(async () => {
  await cleanup(scope)
  scope.userId = undefined
})

async function createFundedUser(balance: number): Promise<string> {
  const userId = await createUser('it-wallet')
  scope.userId = userId
  await seedWalletBalance(userId, balance)
  return userId
}

describe('钱包并发扣减', () => {
  it('余额 100、并发 10 次各扣 30，只成功 3 次且终态余额 10', async () => {
    const userId = await createFundedUser(100)

    // 每个请求独立幂等键：模拟真实并发用户，而不是同一请求的重试
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, index) =>
        walletService.consume(userId, 30, `concurrency-${index}-${randomUUID()}`),
      ),
    )

    const fulfilled = results.filter((item) => item.status === 'fulfilled')
    const rejected = results.filter((item) => item.status === 'rejected')
    expect(fulfilled).toHaveLength(3)
    expect(rejected).toHaveLength(7)

    for (const item of rejected) {
      expect(item.reason).toBeInstanceOf(BusinessException)
      expect(item.reason.code).toBe(ErrorCode.InsufficientBalance)
    }

    expect(await readWalletBalance(userId)).toBe(10)
    expect(await countLedger(userId, 'CONSUME')).toBe(3)
  })

  it('并发扣减后 wallets.balance 恒等于账本变动之和', async () => {
    const userId = await createFundedUser(100)

    await Promise.allSettled(
      Array.from({ length: 4 }, (_, index) =>
        walletService.consume(userId, 30, `invariant-${index}-${randomUUID()}`),
      ),
    )

    const balance = await readWalletBalance(userId)
    expect(balance).toBe(10)
    expect(balance).toBe(await sumLedger(userId))
  })
})
