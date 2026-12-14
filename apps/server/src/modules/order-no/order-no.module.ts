import { Module } from '@nestjs/common'
import { OrderNoService } from './order-no.service.js'

/** 单号模块：依赖全局 RedisModule 提供的 RedisService。 */
@Module({
  providers: [OrderNoService],
  exports: [OrderNoService],
})
export class OrderNoModule {}
