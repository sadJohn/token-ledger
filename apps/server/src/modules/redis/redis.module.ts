import { Global, Module } from '@nestjs/common'
import { RedisService } from './redis.service.js'
import { RedisLockService } from './redis-lock.service.js'

/** 全局 Redis 模块，注册后任意模块可直接注入 RedisService / RedisLockService。 */
@Global()
@Module({
  providers: [RedisService, RedisLockService],
  exports: [RedisService, RedisLockService],
})
export class RedisModule {}
