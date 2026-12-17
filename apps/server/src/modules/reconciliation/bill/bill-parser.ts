import { HttpStatus } from '@nestjs/common'
import { type BillEntry, billEntrySchema, ErrorCode, MessageKey } from '@repo/shared'
import Papa from 'papaparse'
import { BusinessException } from '../../../common/exceptions/business.exception.js'

type RawBillRow = Record<string, string | undefined>

/**
 * 解析支付宝账单 CSV。逐行用 billEntrySchema 校验，任一行不合法即整份拒绝，
 * 避免脏数据进入对账比对产生误报差异。
 */
export function parseAlipayBillCsv(csv: string): BillEntry[] {
  const parsed = Papa.parse<RawBillRow>(csv, { header: true, skipEmptyLines: true })
  const entries: BillEntry[] = []

  parsed.data.forEach((row, index) => {
    const paidAt = row.paid_at?.trim()
    const result = billEntrySchema.safeParse({
      outTradeNo: row.out_trade_no ?? '',
      tradeNo: row.trade_no ?? '',
      totalAmountYuan: row.total_amount?.trim() ?? '',
      tradeStatus: row.trade_status?.trim() ?? '',
      paidAt: paidAt ? paidAt : null,
    })
    if (!result.success) {
      throw new BusinessException(
        ErrorCode.ReconcileBillInvalid,
        MessageKey.ReconcileBillInvalid,
        { row: index + 2 },
        HttpStatus.UNPROCESSABLE_ENTITY,
      )
    }
    entries.push(result.data)
  })

  return entries
}
