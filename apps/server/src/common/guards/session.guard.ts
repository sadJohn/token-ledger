import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common'
import type { NodeRequest } from '@nestjs/platform-node'
import { ErrorCode, MessageKey } from '@repo/shared'
// 必须用值导入：import type 会擦除引用，emitDecoratorMetadata 只能推断出 Function，Nest DI 无法解析
import { AuthService } from '../../modules/auth/auth.service.js'
import type { AuthenticatedRequest } from '../decorators/current-user.decorator.js'
import { BusinessException } from '../exceptions/business.exception.js'

/**
 * 会话守卫：调用 Better Auth 校验请求头中的会话。
 * 未登录抛 401 业务异常（交由全局过滤器输出 UNAUTHORIZED 信封），通过后把用户挂到 request.user。
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<NodeRequest>()
    const user = await this.authService.getSession(request.headers)

    if (!user) {
      throw new BusinessException(
        ErrorCode.Unauthorized,
        MessageKey.Unauthorized,
        undefined,
        HttpStatus.UNAUTHORIZED,
      )
    }

    ;(request as AuthenticatedRequest).user = user
    return true
  }
}
