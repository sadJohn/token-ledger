import { describe, expect, it } from 'vitest'
import { resolveLanguage, translate } from '../src/common/i18n/translate.js'

describe('resolveLanguage', () => {
  it('中文优先的浏览器请求头（带英文兜底）不会误判为英文', () => {
    expect(resolveLanguage('zh-CN,zh;q=0.9,en;q=0.8')).toBe('zh-CN')
  })

  it('英文优先时返回 en-US', () => {
    expect(resolveLanguage('en-US,en;q=0.9,zh-CN;q=0.8')).toBe('en-US')
  })

  it('跳过不支持的语言，取后续第一个受支持的语言', () => {
    expect(resolveLanguage('fr-FR,fr;q=0.9,en;q=0.8')).toBe('en-US')
  })

  it('缺失或不支持的语言回退默认语言', () => {
    expect(resolveLanguage(undefined)).toBe('zh-CN')
    expect(resolveLanguage('fr-FR,fr;q=0.9')).toBe('zh-CN')
  })
})

describe('translate', () => {
  it('按语言返回对应文案', () => {
    expect(translate('order.error.not_found', { lang: 'zh-CN' })).toBe('订单不存在')
    expect(translate('order.error.not_found', { lang: 'en-US' })).toBe('Order not found')
  })

  it('缺失 Key 时原样返回 Key，保证 message 不为空', () => {
    expect(translate('unknown.key', { lang: 'en-US' })).toBe('unknown.key')
  })
})
