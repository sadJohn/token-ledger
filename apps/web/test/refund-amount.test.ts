import { describe, expect, it } from 'vitest'
import {
  acceptYuanInput,
  exceedsRefundable,
} from '@/features/admin/refunds/refund-amount'

describe('refund-amount', () => {
  it('允许空串、整数、一位或两位小数以及输入中的中间态', () => {
    for (const value of ['', '0', '12', '12.', '12.3', '12.34', '001.20']) {
      expect(acceptYuanInput('', value)).toBe(value)
    }
  })

  it('拒绝第三位小数及非金额字符，保留上一次的值', () => {
    for (const rejected of ['1.234', '0.001', '-1', '1e3', '1.2.3', 'abc', '.', '.5', ' 1.20']) {
      expect(acceptYuanInput('1.23', rejected)).toBe('1.23')
    }
  })

  it('从空值开始直接粘贴超过两位小数的内容也不生效', () => {
    expect(acceptYuanInput('', '1.234')).toBe('')
  })

  it('退款金额等于可退额度允许，超出则拦截', () => {
    expect(exceedsRefundable(1000, 1000)).toBe(false)
    expect(exceedsRefundable(999, 1000)).toBe(false)
    expect(exceedsRefundable(1001, 1000)).toBe(true)
    expect(exceedsRefundable(0, 0)).toBe(false)
  })
})
