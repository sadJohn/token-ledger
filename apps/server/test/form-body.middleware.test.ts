import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { formBodyMiddleware } from '../src/common/middleware/form-body.middleware.js'

function requestWith(body: string, contentType: string) {
  const req = Readable.from([Buffer.from(body)]) as unknown as Record<string, unknown> & {
    headers: Record<string, string>
    body?: Record<string, string>
    rawBody?: string
  }
  req.headers = { 'content-type': contentType }
  return req
}

describe('formBodyMiddleware', () => {
  it('解析 urlencoded 表单，保留 rawBody 供审计', async () => {
    const raw = 'out_trade_no=TL1&total_amount=10.00&subject=a%2Bb'
    const req = requestWith(raw, 'application/x-www-form-urlencoded;charset=utf-8')

    await new Promise<void>((resolve, reject) => {
      formBodyMiddleware(req as never, {} as never, (error) => (error ? reject(error) : resolve()))
    })

    expect(req.body).toEqual({ out_trade_no: 'TL1', total_amount: '10.00', subject: 'a+b' })
    expect(req.rawBody).toBe(raw)
  })

  it('非 urlencoded 请求直接放行', async () => {
    const req = requestWith('{}', 'application/json')
    const next = vi.fn()

    formBodyMiddleware(req as never, {} as never, next)

    expect(next).toHaveBeenCalled()
    expect(req.body).toBeUndefined()
  })

  it('空表单解析为空对象而不是报错', async () => {
    const req = requestWith('', 'application/x-www-form-urlencoded')

    await new Promise<void>((resolve, reject) => {
      formBodyMiddleware(req as never, {} as never, (error) => (error ? reject(error) : resolve()))
    })

    expect(req.body).toEqual({})
    expect(req.rawBody).toBe('')
  })
})
