import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common'
import type { NodeRequest } from '@nestjs/platform-node'
import { ErrorCode, MessageKey } from '@repo/shared'
// 必须用值导入：import type 会擦除引用，emitDecoratorMetadata 只能推断出 Function，Nest DI 无法解析
import { AuthService } from '../../modules/auth/auth.service.js'
import type { AuthenticatedRequest } from '../decorators/current-user.decorator.js'
import { BusinessException } from '../exceptions/business.exception.js'

/**
 * 管理员守卫：自行校验会话并校验 role === 'ADMIN'，可单独用于 @UseGuards(AdminGuard)。
 * 无会话抛 401，非管理员抛 403，通过后把用户挂到 request.user 供 @CurrentUser 读取。
 */
@Injectable()
export class AdminGuard implements CanActivate {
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

    if (user.role !== 'ADMIN') {
      throw new BusinessException(
        ErrorCode.Forbidden,
        MessageKey.Forbidden,
        undefined,
        HttpStatus.FORBIDDEN,
      )
    }

    ;(request as AuthenticatedRequest).user = user
    return true
  }
}
