import { HttpStatus } from '@nestjs/common'
import { type BillEntry, ErrorCode } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import { parseAlipayBillCsv } from '../src/modules/reconciliation/bill/bill-parser.js'
import { buildMockBillCsv } from '../src/modules/reconciliation/bill/mock-bill.factory.js'

const entries: BillEntry[] = [
  {
    outTradeNo: 'TL20261215000001',
    tradeNo: '2026121522001400001',
    totalAmountYuan: '10.00',
    tradeStatus: 'TRADE_SUCCESS',
    paidAt: '2026-12-15T02:00:00.000Z',
  },
  {
    outTradeNo: 'TL20261215000002',
    tradeNo: '2026121522001400002',
    totalAmountYuan: '30.00',
    tradeStatus: 'TRADE_SUCCESS',
    paidAt: '2026-12-15T03:00:00.000Z',
  },
]

describe('bill-parser', () => {
  it('生成的 CSV 含支付宝账单表头且能被解析还原为相同 BillEntry[]', () => {
    const csv = buildMockBillCsv({ entries })
    expect(csv).toContain('out_trade_no,trade_no,total_amount,trade_status')
    expect(parseAlipayBillCsv(csv)).toEqual(entries)
  })

  it('dropOutTradeNos 去掉对应行，用于制造渠道无单', () => {
    const csv = buildMockBillCsv({
      entries,
      perturbations: { dropOutTradeNos: ['TL20261215000002'] },
    })
    expect(parseAlipayBillCsv(csv)).toEqual([entries[0]])
  })

  it('extraEntries 追加的行能被解析出，用于制造本地漏单', () => {
    const extra: BillEntry = {
      outTradeNo: 'TL20261215000099',
      tradeNo: '2026121522001400099',
      totalAmountYuan: '20.00',
      tradeStatus: 'TRADE_SUCCESS',
      paidAt: null,
    }
    const csv = buildMockBillCsv({ entries, perturbations: { extraEntries: [extra] } })
    const parsed = parseAlipayBillCsv(csv)
    expect(parsed).toEqual([...entries, extra])
  })

  it('amountOverride 改写的金额是两位小数字符串', () => {
    const csv = buildMockBillCsv({
      entries,
      perturbations: { amountOverride: { TL20261215000001: '9.9' } },
    })
    const parsed = parseAlipayBillCsv(csv)
    expect(parsed[0].totalAmountYuan).toBe('9.90')
    expect(csv).toContain('9.90')
  })

  it('randomize 开启时随机制造三类差异，可注入 rng 复现', () => {
    const csv = buildMockBillCsv({ entries, randomize: true, rng: () => 0 })
    const parsed = parseAlipayBillCsv(csv)

    // 删除首行（渠道无单）、改写次行金额（金额不一致）、追加本地不存在的行（本地漏单）
    expect(parsed).toHaveLength(2)
    expect(parsed.map((entry) => entry.outTradeNo)).not.toContain('TL20261215000001')
    expect(parsed[0]?.outTradeNo).toBe('TL20261215000002')
    expect(parsed[0]?.totalAmountYuan).not.toBe('30.00')
    expect(parsed[1]?.outTradeNo).toMatch(/^MOCK-EXTRA-/)
  })

  it('randomize 在本地无流水时仍追加模拟账单行', () => {
    const parsed = parseAlipayBillCsv(
      buildMockBillCsv({ entries: [], randomize: true, rng: () => 0 }),
    )

    expect(parsed).toHaveLength(1)
    expect(parsed[0]?.outTradeNo).toMatch(/^MOCK-EXTRA-/)
  })

  it('解析到金额非两位小数的非法行时抛 ReconcileBillInvalid（422，带行号）', () => {
    const csv = [
      'out_trade_no,trade_no,total_amount,trade_status,paid_at',
      'TL20261215000001,2026121522001400001,10,TRADE_SUCCESS,2026-12-15T02:00:00.000Z',
    ].join('\n')

    let error: unknown
    try {
      parseAlipayBillCsv(csv)
    } catch (caught) {
      error = caught
    }

    expect(error).toBeInstanceOf(BusinessException)
    const exception = error as BusinessException
    expect(exception.code).toBe(ErrorCode.ReconcileBillInvalid)
    expect(exception.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY)
    expect(exception.params).toEqual({ row: 2 })
  })
})
