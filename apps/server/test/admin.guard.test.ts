import type { ExecutionContext } from '@nestjs/common'
import { ErrorCode } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import { AdminGuard } from '../src/common/guards/admin.guard.js'
import type { AuthService } from '../src/modules/auth/auth.service.js'

function contextWith(request: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext
}

function guardWithSession(user: unknown): AdminGuard {
  const authService = { getSession: vi.fn(async () => user) } as unknown as AuthService
  return new AdminGuard(authService)
}

describe('AdminGuard', () => {
  it('无会话时抛 401 UNAUTHORIZED', async () => {
    const error = await guardWithSession(null)
      .canActivate(contextWith({ headers: {} }))
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.Unauthorized)
    expect((error as BusinessException).getStatus()).toBe(401)
  })

  it('普通用户抛 403 FORBIDDEN', async () => {
    const error = await guardWithSession({ id: 'u1', email: 'u1@test.local', role: 'USER' })
      .canActivate(contextWith({ headers: {} }))
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.Forbidden)
    expect((error as BusinessException).getStatus()).toBe(403)
  })

  it('管理员放行并把用户挂到 request.user', async () => {
    const admin = { id: 'u2', email: 'admin@test.local', role: 'ADMIN' }
    const request: Record<string, unknown> = { headers: {} }

    await expect(guardWithSession(admin).canActivate(contextWith(request))).resolves.toBe(true)
    expect(request.user).toEqual(admin)
  })
})
