import { ErrorCode } from '@repo/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, apiGet, apiPost, unwrapEnvelope } from '@/lib/api-client'
import { ApiError } from '@/lib/api-error'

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

describe('apiGet / apiPost', () => {
  it('apiGet 解包信封直接返回 data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              code: ErrorCode.Success,
              messageKey: 'common.ok',
              message: 'ok',
              data: [{ id: 'p1' }],
              timestamp: 1,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      ),
    )

    await expect(apiGet<{ id: string }[]>('products')).resolves.toEqual([{ id: 'p1' }])
  })

  it('apiPost 业务失败时抛 ApiError 且携带 messageKey', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              code: ErrorCode.ProductNotFound,
              messageKey: 'product.error.not_found',
              message: '商品不存在',
              data: null,
              timestamp: 1,
            }),
            { status: 404, headers: { 'content-type': 'application/json' } },
          ),
      ),
    )

    await expect(apiPost('orders', { productId: 'p1' })).rejects.toBeInstanceOf(ApiError)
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

  it('请求携带当前界面语言的 Accept-Language', async () => {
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

    const request = fetchMock.mock.calls[0]?.[0] as Request
    expect(request.headers.get('Accept-Language')).toBe('zh-CN')
  })
})
