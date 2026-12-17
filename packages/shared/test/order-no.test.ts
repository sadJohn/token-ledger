import { describe, expect, it } from 'vitest'
import { buildOrderNo, formatOrderNoDay } from '../src/utils/order-no.js'

describe('buildOrderNo', () => {
  it('拼出 22 位订单号并按 UTC 格式化时间', () => {
    expect(buildOrderNo('TL', new Date('2026-12-13T17:30:05Z'), 123)).toBe('TL20261213173005000123')
  })

  it('带时区偏移的入参也按 UTC 输出，不受服务器时区影响', () => {
    expect(buildOrderNo('RF', new Date('2026-12-31T23:30:05-05:00'), 1)).toBe(
      'RF20270101043005000001',
    )
  })

  it('序列超过 999999 抛 RangeError', () => {
    expect(() => buildOrderNo('TL', new Date(), 1_000_000)).toThrow(RangeError)
  })

  it('序列小于 1 抛 RangeError', () => {
    expect(() => buildOrderNo('TL', new Date(), 0)).toThrow(RangeError)
  })
})

describe('formatOrderNoDay', () => {
  it('返回按 UTC 计算的日期分片', () => {
    expect(formatOrderNoDay(new Date('2026-12-31T23:30:05-05:00'))).toBe('20270101')
  })
})
