import { Global, Module } from '@nestjs/common'
import { RedisService } from './redis.service.js'

/** 全局 Redis 模块，注册后任意模块可直接注入 RedisService。 */
@Global()
@Module({
  providers: [RedisService],
  exports: [RedisService],
})
export class RedisModule {}
