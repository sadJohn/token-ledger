import { Injectable } from '@nestjs/common'
import {
  type BillEntry,
  centsToYuan,
  type Paginated,
  type ReconciliationDiscrepancyItem,
  type ReconciliationDiscrepancyType,
  type ReconciliationQuery,
  type ReconciliationRunRequest,
  type ReconciliationRunResult,
  yuanToCents,
} from '@repo/shared'
import { uuidv7 } from 'uuidv7'
import { parseAlipayBillCsv } from './bill/bill-parser.js'
import { buildMockBillCsv } from './bill/mock-bill.factory.js'
// ReconciliationRepository 必须值导入：import type 会被擦除，emitDecoratorMetadata 只能推断出 Function，Nest DI 无法解析
import {
  type LocalPaymentSnapshot,
  type ReconciliationDiscrepancy,
  ReconciliationRepository,
} from './reconciliation.repository.js'

export type { LocalPaymentSnapshot } from './reconciliation.repository.js'

const DAY_MS = 86_400_000
// 支付宝账单按东八区自然日切分，存储时间为 UTC，需换算区间边界
const BILL_TIMEZONE_OFFSET = '+08:00'
const CHANNEL_SUCCESS_STATUSES = new Set(['TRADE_SUCCESS', 'TRADE_FINISHED'])

/** 账单日期（YYYY-MM-DD，东八区）→ UTC 查询区间 [from, to) */
function billDayRange(billDate: string): { from: Date; to: Date } {
  const from = new Date(`${billDate}T00:00:00${BILL_TIMEZONE_OFFSET}`)
  return { from, to: new Date(from.getTime() + DAY_MS) }
}

/**
 * 以商户交易号（out_trade_no）为键做双向外连接比对（纯函数），不假设其与订单号相等：
 * - 渠道成功但本地无成功记录 → LOCAL_MISSING（本地漏单）
 * - 本地成功但渠道账单无成功记录 → CHANNEL_MISSING（渠道无单）
 * - 两侧都有但金额（分）不一致 → AMOUNT_MISMATCH
 */
export function compareBillWithLocal(input: {
  bill: BillEntry[]
  local: LocalPaymentSnapshot[]
}): ReconciliationDiscrepancy[] {
  const discrepancies: ReconciliationDiscrepancy[] = []

  const billSuccessByNo = new Map<string, BillEntry>()
  for (const entry of input.bill) {
    if (CHANNEL_SUCCESS_STATUSES.has(entry.tradeStatus)) {
      billSuccessByNo.set(entry.outTradeNo, entry)
    }
  }

  const localSuccessByNo = new Map<string, LocalPaymentSnapshot>()
  for (const snapshot of input.local) {
    if (snapshot.status === 'SUCCESS') {
      localSuccessByNo.set(snapshot.outTradeNo, snapshot)
    }
  }

  for (const entry of input.bill) {
    if (!CHANNEL_SUCCESS_STATUSES.has(entry.tradeStatus)) {
      continue
    }

    const channelAmountCents = yuanToCents(entry.totalAmountYuan)
    const local = localSuccessByNo.get(entry.outTradeNo)
    if (!local) {
      // 本地查不到对应流水时只能上报渠道侧商户交易号，无法映射到业务订单号
      discrepancies.push({
        type: 'LOCAL_MISSING',
        orderNo: entry.outTradeNo,
        localAmountCents: null,
        channelAmountCents,
        tradeNo: entry.tradeNo,
      })
      continue
    }

    if (local.amountCents !== channelAmountCents) {
      discrepancies.push({
        type: 'AMOUNT_MISMATCH',
        orderNo: local.orderNo,
        localAmountCents: local.amountCents,
        channelAmountCents,
        tradeNo: entry.tradeNo,
      })
    }
  }

  for (const local of localSuccessByNo.values()) {
    if (!billSuccessByNo.has(local.outTradeNo)) {
      discrepancies.push({
        type: 'CHANNEL_MISSING',
        orderNo: local.orderNo,
        localAmountCents: local.amountCents,
        channelAmountCents: null,
        tradeNo: null,
      })
    }
  }

  return discrepancies
}

function countByType(
  discrepancies: ReconciliationDiscrepancy[],
): Record<ReconciliationDiscrepancyType, number> {
  const byType: Record<ReconciliationDiscrepancyType, number> = {
    LOCAL_MISSING: 0,
    CHANNEL_MISSING: 0,
    AMOUNT_MISMATCH: 0,
  }
  for (const discrepancy of discrepancies) {
    byType[discrepancy.type] += 1
  }
  return byType
}

@Injectable()
export class ReconciliationService {
  constructor(private readonly repository: ReconciliationRepository) {}

  /**
   * 执行一次对账：MOCK 来源用当日本地成功流水生成模拟账单，
   * 解析后走同一套比对逻辑；成功回填计数，异常把批次置 FAILED 后原样抛。
   */
  async run(input: ReconciliationRunRequest): Promise<ReconciliationRunResult> {
    const runId = uuidv7()
    await this.repository.startRun({ id: runId, billDate: input.billDate })

    try {
      const { from, to } = billDayRange(input.billDate)
      const local = await this.repository.findSuccessfulPayments(from, to)
      const localSuccess = local.filter((payment) => payment.status === 'SUCCESS')

      const entries: BillEntry[] = localSuccess.map((payment) => ({
        outTradeNo: payment.outTradeNo,
        tradeNo: payment.tradeNo ?? payment.orderNo,
        totalAmountYuan: centsToYuan(payment.amountCents),
        tradeStatus: 'TRADE_SUCCESS',
        paidAt: null,
      }))
      const bill = parseAlipayBillCsv(buildMockBillCsv({ entries, randomize: input.randomize }))
      const discrepancies = compareBillWithLocal({ bill, local })

      await this.repository.completeRun({
        id: runId,
        billEntryCount: bill.length,
        localRecordCount: local.length,
        discrepancies,
      })

      return {
        runId,
        billDate: input.billDate,
        billEntryCount: bill.length,
        localRecordCount: local.length,
        discrepancyCount: discrepancies.length,
        byType: countByType(discrepancies),
      }
    } catch (error) {
      // 回写失败状态本身出错时不覆盖原始异常，原始错误才是排查依据
      await this.repository.failRun(runId).catch(() => undefined)
      throw error
    }
  }

  async listDiscrepancies(
    query: ReconciliationQuery,
  ): Promise<Paginated<ReconciliationDiscrepancyItem>> {
    return this.repository.listDiscrepancies(query)
  }
}
