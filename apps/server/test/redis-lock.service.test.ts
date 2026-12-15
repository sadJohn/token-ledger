import { describe, expect, it, vi } from 'vitest'
import type { RedisService } from '../src/modules/redis/redis.service.js'
import { RedisLockService } from '../src/modules/redis/redis-lock.service.js'

function fakeRedis(setResults: Array<'OK' | null>) {
  const set = vi.fn(async () => setResults.shift() ?? null)
  const evalScript = vi.fn(async () => 1)
  const service = { getClient: () => ({ set, eval: evalScript }) } as unknown as RedisService
  return { service, set, evalScript }
}

describe('RedisLockService', () => {
  it('SET NX 成功时返回 token，释放时用 Lua 比对 token', async () => {
    const { service, set, evalScript } = fakeRedis(['OK'])
    const lock = new RedisLockService(service)

    const token = await lock.acquireWithRetry('lock:payment:notify:TL1', {
      ttlMs: 30_000,
      attempts: 3,
      intervalMs: 0,
    })

    expect(token).toBeTruthy()
    expect(set).toHaveBeenCalledWith('lock:payment:notify:TL1', token, 'PX', 30_000, 'NX')
    await lock.release('lock:payment:notify:TL1', token as string)
    expect(evalScript).toHaveBeenCalledWith(expect.any(String), 1, 'lock:payment:notify:TL1', token)
  })

  it('连续抢占失败时返回 null', async () => {
    const { service } = fakeRedis([null, null, null])
    const lock = new RedisLockService(service)

    await expect(
      lock.acquireWithRetry('lock:payment:notify:TL1', {
        ttlMs: 30_000,
        attempts: 3,
        intervalMs: 0,
      }),
    ).resolves.toBeNull()
  })

  it('第一次失败、第二次成功时返回新 token', async () => {
    const { service } = fakeRedis([null, 'OK'])
    const lock = new RedisLockService(service)

    await expect(
      lock.acquireWithRetry('lock:payment:notify:TL1', {
        ttlMs: 30_000,
        attempts: 2,
        intervalMs: 0,
      }),
    ).resolves.toBeTruthy()
  })
})
