import type { BillEntry } from '@repo/shared'
import Big from 'big.js'
import Papa from 'papaparse'

/** 模拟账单输入：entries 为真实账单行，perturbations 用于构造对账差异场景。 */
export type MockBillInput = {
  entries: BillEntry[]
  perturbations?: {
    /** 从账单中删除这些商户订单号，制造「渠道无单」 */
    dropOutTradeNos?: string[]
    /** 追加本地不存在的账单行，制造「本地漏单」 */
    extraEntries?: BillEntry[]
    /** 按 outTradeNo 改写金额（元字符串），制造「金额不一致」 */
    amountOverride?: Record<string, string>
  }
}

const BILL_FIELDS = ['out_trade_no', 'trade_no', 'total_amount', 'trade_status', 'paid_at']

/** 生成支付宝风格的账单 CSV，供本地模拟对账来源使用。 */
export function buildMockBillCsv(input: MockBillInput): string {
  const dropped = new Set(input.perturbations?.dropOutTradeNos ?? [])
  const overrides = input.perturbations?.amountOverride ?? {}
  const entries = [...input.entries, ...(input.perturbations?.extraEntries ?? [])]

  const rows = entries
    .filter((entry) => !dropped.has(entry.outTradeNo))
    .map((entry) => {
      const override = overrides[entry.outTradeNo]
      // 改写金额统一规范为两位小数的元字符串，避免下游正则校验失败
      const totalAmountYuan = override
        ? new Big(override).toFixed(2, Big.roundHalfUp)
        : entry.totalAmountYuan
      return [
        entry.outTradeNo,
        entry.tradeNo,
        totalAmountYuan,
        entry.tradeStatus,
        entry.paidAt ?? '',
      ]
    })

  return Papa.unparse({ fields: BILL_FIELDS, data: rows })
}
