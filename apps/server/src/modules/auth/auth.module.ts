import { Global, Module } from '@nestjs/common'
import { AuthService } from './auth.service.js'

/** 全局模块：SessionGuard 分散在各业务模块，AuthService 需随处可注入。 */
@Global()
@Module({
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
