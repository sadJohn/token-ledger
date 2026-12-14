import type { AnyRouter } from '@tanstack/react-router'
import { describe, expect, it, vi } from 'vitest'
import { navigateSafely, safeRedirectPath } from '@/lib/safe-redirect'

describe('safeRedirectPath', () => {
  it('保留站内绝对路径与查询参数', () => {
    expect(safeRedirectPath('/')).toBe('/')
    expect(safeRedirectPath('/checkout/result?out_trade_no=1#top')).toBe(
      '/checkout/result?out_trade_no=1#top',
    )
  })

  it('拒绝外链、协议相对地址与伪协议', () => {
    for (const value of [
      'https://evil.example.com',
      '//evil.example.com',
      '/\\evil.example.com',
      'javascript:alert(1)',
      '/\t/evil.example.com',
      'relative/path',
    ]) {
      expect(safeRedirectPath(value)).toBe('/')
    }
  })

  it('非法输入回退到指定路径', () => {
    expect(safeRedirectPath(undefined, '/login')).toBe('/login')
    expect(safeRedirectPath('', '/login')).toBe('/login')
    expect(safeRedirectPath(123)).toBe('/')
  })
})

describe('navigateSafely', () => {
  it('把校验后的站内路径交给路由', async () => {
    const navigate = vi.fn(async () => undefined)
    const router = { navigate } as unknown as AnyRouter

    await navigateSafely(router, '//evil.example.com')
    expect(navigate).toHaveBeenCalledWith({ href: '/' })
  })

  it('保留站内路径的查询参数', async () => {
    const navigate = vi.fn(async () => undefined)
    const router = { navigate } as unknown as AnyRouter

    await navigateSafely(router, '/checkout/result?out_trade_no=TL1')
    expect(navigate).toHaveBeenCalledWith({ href: '/checkout/result?out_trade_no=TL1' })
  })
})
