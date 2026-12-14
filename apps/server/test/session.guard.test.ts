import type { ExecutionContext } from '@nestjs/common'
import { ErrorCode } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import { SessionGuard } from '../src/common/guards/session.guard.js'
import type { AuthService } from '../src/modules/auth/auth.service.js'

function contextWith(request: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext
}

describe('SessionGuard', () => {
  it('无会话时抛 401 UNAUTHORIZED 业务异常', async () => {
    const authService = { getSession: vi.fn(async () => null) } as unknown as AuthService
    const guard = new SessionGuard(authService)

    const error = await guard
      .canActivate(contextWith({ headers: {} }))
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.Unauthorized)
    expect((error as BusinessException).getStatus()).toBe(401)
  })

  it('有会话时把用户挂到 request.user 并放行', async () => {
    const authService = {
      getSession: vi.fn(async () => ({ id: 'u1', email: 'u1@test.local' })),
    } as unknown as AuthService
    const request: Record<string, unknown> = { headers: {} }

    await expect(new SessionGuard(authService).canActivate(contextWith(request))).resolves.toBe(
      true,
    )
    expect(request.user).toEqual({ id: 'u1', email: 'u1@test.local' })
  })
})
