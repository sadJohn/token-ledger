import { type BillEntry, centsToYuan, yuanToCents } from '@repo/shared'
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
  /** 随机制造漏单/无单/金额不一致，便于联调对账报表 */
  randomize?: boolean
  /** 随机源，默认 Math.random；单测可注入固定值获得可复现结果 */
  rng?: () => number
}

const BILL_FIELDS = ['out_trade_no', 'trade_no', 'total_amount', 'trade_status', 'paid_at']

/** 从 [0, total) 中按随机源不放回抽取 count 个下标。 */
function pickIndexes(total: number, count: number, rng: () => number): number[] {
  const pool = Array.from({ length: total }, (_, index) => index)
  const picked: number[] = []
  for (let step = 0; step < count && pool.length > 0; step += 1) {
    const [index] = pool.splice(Math.floor(rng() * pool.length), 1)
    if (index !== undefined) {
      picked.push(index)
    }
  }
  return picked
}

function buildRandomExtraEntry(index: number, rng: () => number): BillEntry {
  const token = Math.floor(rng() * 1_000_000)
    .toString()
    .padStart(6, '0')
  return {
    outTradeNo: `MOCK-EXTRA-${index}-${token}`,
    tradeNo: `MOCK-TRADE-${index}-${token}`,
    // 金额限制在 1.00 ~ 999.99 元，保证是合法的两位小数元字符串
    totalAmountYuan: centsToYuan(100 + Math.floor(rng() * 99_900)),
    tradeStatus: 'TRADE_SUCCESS',
    paidAt: null,
  }
}

/** 随机扰动：至少制造一类差异，便于手动对账时稳定看到报表效果。 */
function buildRandomPerturbations(
  entries: BillEntry[],
  rng: () => number,
): NonNullable<MockBillInput['perturbations']> {
  if (entries.length === 0) {
    return { extraEntries: [buildRandomExtraEntry(0, rng)] }
  }

  const dropCount = Math.max(1, Math.floor(entries.length * 0.15))
  const droppedIndexes = new Set(pickIndexes(entries.length, dropCount, rng))
  const remaining = entries.filter((_, index) => !droppedIndexes.has(index))

  const overrideCount = Math.min(remaining.length, Math.max(1, Math.floor(entries.length * 0.15)))
  const amountOverride: Record<string, string> = {}
  for (const index of pickIndexes(remaining.length, overrideCount, rng)) {
    const target = remaining[index]
    if (!target) {
      continue
    }
    // 至少偏移 1 分，防止随机偏移为 0 时金额仍与本地一致
    const delta = 1 + Math.floor(rng() * 100)
    amountOverride[target.outTradeNo] = centsToYuan(yuanToCents(target.totalAmountYuan) + delta)
  }

  const extraCount = 1 + Math.floor(rng() * 2)
  const extraEntries = Array.from({ length: extraCount }, (_, index) =>
    buildRandomExtraEntry(index, rng),
  )

  return {
    dropOutTradeNos: entries
      .filter((_, index) => droppedIndexes.has(index))
      .map((entry) => entry.outTradeNo),
    amountOverride,
    extraEntries,
  }
}

/** 生成支付宝风格的账单 CSV，供本地模拟对账来源使用。 */
export function buildMockBillCsv(input: MockBillInput): string {
  const rng = input.rng ?? Math.random
  const randomized = input.randomize ? buildRandomPerturbations(input.entries, rng) : {}
  const dropped = new Set([
    ...(input.perturbations?.dropOutTradeNos ?? []),
    ...(randomized.dropOutTradeNos ?? []),
  ])
  // 显式传入的改写优先于随机改写，避免测试里覆盖失效
  const overrides = {
    ...randomized.amountOverride,
    ...input.perturbations?.amountOverride,
  }
  const entries = [
    ...input.entries,
    ...(input.perturbations?.extraEntries ?? []),
    ...(randomized.extraEntries ?? []),
  ]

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
