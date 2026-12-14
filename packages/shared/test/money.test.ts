import { describe, expect, it } from 'vitest'
import { centsToYuan, yuanToCents } from '../src/utils/money.js'

describe('centsToYuan', () => {
  it('1999 分输出 19.99', () => expect(centsToYuan(1999)).toBe('19.99'))
  it('0 分输出 0.00', () => expect(centsToYuan(0)).toBe('0.00'))
  it('1 分输出 0.01', () => expect(centsToYuan(1)).toBe('0.01'))
  it('避免浮点误差：1010 分输出 10.10', () => expect(centsToYuan(1010)).toBe('10.10'))
})

describe('yuanToCents', () => {
  it('19.99 元换算 1999 分', () => expect(yuanToCents('19.99')).toBe(1999))
  it('0.1 元换算 10 分', () => expect(yuanToCents('0.1')).toBe(10))
  it('19.999 元四舍五入为 2000 分', () => expect(yuanToCents('19.999')).toBe(2000))
  it('往返换算保持一致', () => expect(centsToYuan(yuanToCents('123.45'))).toBe('123.45'))
})
