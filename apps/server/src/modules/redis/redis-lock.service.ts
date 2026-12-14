import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { Injectable } from '@nestjs/common'
import { RedisService } from './redis.service.js'

/** 释放脚本：只有 token 匹配才删除，避免锁过期后被其他实例持有却误删。 */
const RELEASE_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
end
return 0
`

@Injectable()
export class RedisLockService {
  constructor(private readonly redisService: RedisService) {}

  /** SET NX PX 抢锁；返回 token 用于安全释放。 */
  private async acquire(key: string, ttlMs: number): Promise<string | null> {
    const token = randomUUID()
    const result = await this.redisService.getClient().set(key, token, 'PX', ttlMs, 'NX')
    return result === 'OK' ? token : null
  }

  /** 按固定间隔重试抢锁；全部失败返回 null，由调用方决定是否让渠道稍后重试。 */
  async acquireWithRetry(
    key: string,
    options: { ttlMs: number; attempts: number; intervalMs: number },
  ): Promise<string | null> {
    for (let attempt = 0; attempt < options.attempts; attempt += 1) {
      const token = await this.acquire(key, options.ttlMs)
      if (token) {
        return token
      }
      if (attempt < options.attempts - 1 && options.intervalMs > 0) {
        await delay(options.intervalMs)
      }
    }
    return null
  }

  /** Lua 原子比对并删除，绝不在 token 不匹配时释放。 */
  async release(key: string, token: string): Promise<void> {
    await this.redisService.getClient().eval(RELEASE_SCRIPT, 1, key, token)
  }
}
