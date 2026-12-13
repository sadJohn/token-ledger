import { afterAll, describe, expect, it } from 'vitest'
import { ConfigService } from '../src/config/config.service.js'
import { RedisService } from '../src/modules/redis/redis.service.js'

const service = new RedisService(new ConfigService())

afterAll(async () => {
  await service.onModuleDestroy()
})

describe('RedisService', () => {
  it('ping 返回 PONG', async () => {
    await expect(service.ping()).resolves.toBe('PONG')
  })
})
