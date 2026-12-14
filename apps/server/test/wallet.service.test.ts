import { ErrorCode } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import type { WalletRepository } from '../src/modules/wallet/wallet.repository.js'
import { WalletService } from '../src/modules/wallet/wallet.service.js'

function fakeRepo(overrides: { findByUserId?: unknown; consume?: unknown } = {}) {
  const findByUserId = vi.fn(overrides.findByUserId ?? (async () => null))
  const consume = vi.fn(overrides.consume ?? (async () => ({ balance: 90, replayed: false })))
  return {
    repository: { findByUserId, consume } as unknown as WalletRepository,
    findByUserId,
    consume,
  }
}

describe('WalletService.getWallet', () => {
  it('没有钱包时返回 0 余额与 null 到期时间', async () => {
    const { repository } = fakeRepo()

    await expect(new WalletService(repository).getWallet('u1')).resolves.toEqual({
      balance: 0,
      subscriptionExpiresAt: null,
    })
  })

  it('有时间字段时输出 ISO 字符串', async () => {
    const { repository } = fakeRepo({
      findByUserId: async () => ({
        userId: 'u1',
        balance: 100,
        subscriptionExpiresAt: new Date('2027-01-13T00:00:00.000Z'),
        version: 2,
        updatedAt: new Date('2026-12-14T00:00:00.000Z'),
      }),
    })

    await expect(new WalletService(repository).getWallet('u1')).resolves.toEqual({
      balance: 100,
      subscriptionExpiresAt: '2027-01-13T00:00:00.000Z',
    })
  })
})

describe('WalletService.consume', () => {
  const key = 'idem-key-0001'

  it('透传扣减结果并回显扣减点数', async () => {
    const { repository, consume } = fakeRepo({
      consume: async () => ({ balance: 90, replayed: false }),
    })

    await expect(new WalletService(repository).consume('u1', 10, key)).resolves.toEqual({
      balance: 90,
      chargedPoints: 10,
    })
    expect(consume).toHaveBeenCalledWith('u1', 10, key)
  })

  it('幂等回放时返回首次扣减后的余额', async () => {
    const { repository } = fakeRepo({ consume: async () => ({ balance: 90, replayed: true }) })

    await expect(new WalletService(repository).consume('u1', 10, key)).resolves.toEqual({
      balance: 90,
      chargedPoints: 10,
    })
  })

  it('余额不足异常原样向上抛', async () => {
    const error = new BusinessException(
      ErrorCode.InsufficientBalance,
      'wallet.error.insufficient_balance',
      undefined,
      409,
    )
    const { repository } = fakeRepo({
      consume: async () => {
        throw error
      },
    })

    await expect(new WalletService(repository).consume('u1', 10, key)).rejects.toBe(error)
  })
})
