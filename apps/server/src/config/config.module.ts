import { Global, Module } from '@nestjs/common'
import { ConfigService } from './config.service.js'

/** 全局配置模块，注册后任意模块可直接注入 ConfigService，无需重复 imports。 */
@Global()
@Module({
  providers: [ConfigService],
  exports: [ConfigService],
})
export class ConfigModule {}
