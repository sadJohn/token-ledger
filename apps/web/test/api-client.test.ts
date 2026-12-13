import { ErrorCode } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import { unwrapEnvelope } from '../src/lib/api-client'
import { ApiError } from '../src/lib/api-error'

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
