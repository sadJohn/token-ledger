import { describe, expect, it } from 'vitest'
import { buildOrderNo } from '../src/utils/order-no.js'

describe('buildOrderNo', () => {
  it('拼出 22 位订单号', () => {
    expect(buildOrderNo('TL', new Date(2026, 11, 13, 17, 30, 5), 123)).toBe(
      'TL20261213173005000123',
    )
  })
  it('序列补零到 6 位', () => {
    expect(buildOrderNo('RF', new Date(2026, 11, 13, 17, 30, 5), 1)).toBe('RF20261213173005000001')
  })
  it('序列超过 999999 抛 RangeError', () => {
    expect(() => buildOrderNo('TL', new Date(), 1_000_000)).toThrow(RangeError)
  })
  it('序列小于 1 抛 RangeError', () => {
    expect(() => buildOrderNo('TL', new Date(), 0)).toThrow(RangeError)
  })
})
