import { HttpStatus, Injectable } from '@nestjs/common'
import {
  buildOrderNo,
  ErrorCode,
  formatOrderNoDay,
  MessageKey,
  type OrderNoPrefix,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
// 必须用值导入：import type 会在编译期擦除引用，导致 emitDecoratorMetadata 只能推断出 Function，Nest DI 无法解析
import { RedisService } from '../redis/redis.service.js'

/** 日序列 key 的 TTL：2 天足够覆盖跨零点仍在途的并发，且不让 key 无限堆积（spec §3.7）。 */
const SEQ_TTL_SECONDS = 172_800

@Injectable()
export class OrderNoService {
  constructor(private readonly redisService: RedisService) {}

  /** Redis 日序列 INCR；任一步失败直接抛 ORDER_NO_UNAVAILABLE，不降级、不返回占位单号。 */
  async next(prefix: OrderNoPrefix): Promise<string> {
    // 同一次取时：保证日序列 key 与单号内时间戳使用同一 UTC 日期口径，避免跨零点时分裂
    const now = new Date()
    const key = `seq:order:${formatOrderNoDay(now)}`

    let seq: number
    try {
      const client = this.redisService.getClient()
      seq = await client.incr(key)
      if (seq === 1) {
        await client.expire(key, SEQ_TTL_SECONDS)
      }
    } catch {
      throw new BusinessException(
        ErrorCode.OrderNoUnavailable,
        MessageKey.OrderNoUnavailable,
        undefined,
        HttpStatus.SERVICE_UNAVAILABLE,
      )
    }

    // buildOrderNo 的 RangeError（单日序列超 999999）不在此处吞掉：那是真实缺陷，不应伪装成 Redis 不可用
    return buildOrderNo(prefix, now, seq)
  }
}
