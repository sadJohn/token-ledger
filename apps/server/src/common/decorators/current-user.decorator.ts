import { createParamDecorator, type ExecutionContext } from '@nestjs/common'
import type { NodeRequest } from '@nestjs/platform-node'
import type { SessionUser } from '../../modules/auth/auth.service.js'

/** SessionGuard 放行后，请求对象上必然带有已认证用户。 */
export interface AuthenticatedRequest extends NodeRequest {
  user: SessionUser
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): SessionUser =>
    context.switchToHttp().getRequest<AuthenticatedRequest>().user,
)
