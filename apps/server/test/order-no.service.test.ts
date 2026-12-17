import { ErrorCode } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import { OrderNoService } from '../src/modules/order-no/order-no.service.js'
import type { RedisService } from '../src/modules/redis/redis.service.js'

function fakeRedis(overrides: { incr?: () => Promise<number>; expire?: () => Promise<number> }) {
  const incr = vi.fn(overrides.incr ?? (async () => 123))
  const expire = vi.fn(overrides.expire ?? (async () => 1))
  return {
    service: { getClient: () => ({ incr, expire }) } as unknown as RedisService,
    incr,
    expire,
  }
}

describe('OrderNoService.next', () => {
  it('首次序列自增时设置 2 天 TTL 并返回 22 位单号', async () => {
    const { service, expire } = fakeRedis({ incr: async () => 1 })
    const orderNo = await new OrderNoService(service).next('TL')

    expect(orderNo).toMatch(/^TL\d{14}000001$/)
    expect(expire).toHaveBeenCalledTimes(1)
  })

  it('日序列 key 与单号时间戳统一按 UTC 生成', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-17T23:30:05Z'))
    try {
      const { service, incr } = fakeRedis({ incr: async () => 7 })
      const orderNo = await new OrderNoService(service).next('TL')

      expect(incr).toHaveBeenCalledWith('seq:order:20261217')
      expect(orderNo).toBe('TL20261217233005000007')
    } finally {
      vi.useRealTimers()
    }
  })

  it('Redis 不可用时抛 ORDER_NO_UNAVAILABLE 业务异常（503）', async () => {
    const { service } = fakeRedis({
      incr: async () => {
        throw new Error('connect ECONNREFUSED')
      },
    })

    const error = await new OrderNoService(service).next('TL').catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.OrderNoUnavailable)
    expect((error as BusinessException).getStatus()).toBe(503)
  })
})
