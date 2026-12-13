import { ErrorCode } from '@repo/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, unwrapEnvelope } from '../src/lib/api-client'
import { ApiError } from '../src/lib/api-error'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('unwrapEnvelope', () => {
  it('返回 SUCCESS 信封中的 data', () => {
    const data = unwrapEnvelope({
      code: ErrorCode.Success,
      messageKey: 'common.ok',
      message: '操作成功',
      data: { ok: true },
      timestamp: 1_700_000_000_000,
    })

    expect(data).toEqual({ ok: true })
  })

  it('业务失败时抛出携带 messageKey 的 ApiError', () => {
    const failed = {
      code: 'INSUFFICIENT_BALANCE',
      messageKey: 'wallet.error.insufficient_balance',
      message: '余额不足',
      data: null,
      timestamp: 1_700_000_000_000,
    }

    expect(() => unwrapEnvelope(failed)).toThrow(ApiError)

    try {
      unwrapEnvelope(failed)
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError)
      expect((error as ApiError).messageKey).toBe('wallet.error.insufficient_balance')
    }
  })
})

describe('api', () => {
  it('请求默认携带跨域 Cookie 凭据', async () => {
    const fetchMock = vi.fn(
      async (_input: unknown, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            code: ErrorCode.Success,
            messageKey: 'common.ok',
            message: 'ok',
            data: {},
            timestamp: 1_700_000_000_000,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    )
    vi.stubGlobal('fetch', fetchMock)

    await api.get('health')

    // ky 2 把选项烘焙进 Request 对象，credentials 从 Request 上读取
    const request = fetchMock.mock.calls[0]?.[0] as Request
    expect(request).toBeInstanceOf(Request)
    expect(request.credentials).toBe('include')
  })
})
