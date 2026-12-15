import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api-error'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('postPlaygroundCompletionsApi', () => {
  it('POST playground/completions 并解包 data', async () => {
    const fetchMock = vi.fn(
      async (_input: unknown, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            code: 'SUCCESS',
            messageKey: 'common.ok',
            message: 'ok',
            data: { replyKey: 'playground.mock_reply', balance: 90, chargedPoints: 10 },
            timestamp: 1,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const { postPlaygroundCompletionsApi } = await import('../src/features/wallet/api')
    await expect(
      postPlaygroundCompletionsApi({ prompt: 'hi', points: 10, idempotencyKey: 'idem-key-0001' }),
    ).resolves.toEqual({
      replyKey: 'playground.mock_reply',
      balance: 90,
      chargedPoints: 10,
    })

    // ky 2 把方法与地址烘焙进 Request 对象，断言需从 Request 上读取
    const request = fetchMock.mock.calls[0]?.[0] as Request
    expect(request).toBeInstanceOf(Request)
    expect(request.method).toBe('POST')
    expect(request.url).toContain('playground/completions')
  })

  it('余额不足时抛 ApiError 并携带 INSUFFICIENT_BALANCE', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              code: 'INSUFFICIENT_BALANCE',
              messageKey: 'wallet.error.insufficient_balance',
              message: '算力积分余额不足',
              data: null,
              timestamp: 1,
            }),
            { status: 409, headers: { 'content-type': 'application/json' } },
          ),
      ),
    )

    const { postPlaygroundCompletionsApi } = await import('../src/features/wallet/api')
    const error = await postPlaygroundCompletionsApi({
      prompt: 'hi',
      points: 10,
      idempotencyKey: 'idem-key-0002',
    }).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).code).toBe('INSUFFICIENT_BALANCE')
  })
})
