import type { BillEntry } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import type { ReconciliationRepository } from '../src/modules/reconciliation/reconciliation.repository.js'
import {
  compareBillWithLocal,
  type LocalPaymentSnapshot,
  ReconciliationService,
} from '../src/modules/reconciliation/reconciliation.service.js'

function billEntry(overrides: Partial<BillEntry> = {}): BillEntry {
  return {
    outTradeNo: 'PAY20261215000001',
    tradeNo: '2026121522001400001',
    totalAmountYuan: '10.00',
    tradeStatus: 'TRADE_SUCCESS',
    paidAt: '2026-12-15T02:00:00.000Z',
    ...overrides,
  }
}

function localSnapshot(overrides: Partial<LocalPaymentSnapshot> = {}): LocalPaymentSnapshot {
  return {
    orderNo: 'TL20261215000001',
    outTradeNo: 'PAY20261215000001',
    amountCents: 1000,
    tradeNo: '2026121522001400001',
    status: 'SUCCESS',
    ...overrides,
  }
}

describe('compareBillWithLocal', () => {
  it('账单成功但本地无成功记录时识别为 LOCAL_MISSING', () => {
    const result = compareBillWithLocal({
      bill: [billEntry()],
      local: [localSnapshot({ status: 'INIT' })],
    })
    expect(result).toEqual([
      {
        type: 'LOCAL_MISSING',
        orderNo: 'PAY20261215000001',
        localAmountCents: null,
        channelAmountCents: 1000,
        tradeNo: '2026121522001400001',
      },
    ])
  })

  it('本地成功但账单无该单时识别为 CHANNEL_MISSING', () => {
    const result = compareBillWithLocal({
      bill: [],
      local: [localSnapshot({ orderNo: 'TL20261215000002', outTradeNo: 'PAY20261215000002' })],
    })
    expect(result).toEqual([
      {
        type: 'CHANNEL_MISSING',
        orderNo: 'TL20261215000002',
        localAmountCents: 1000,
        channelAmountCents: null,
        tradeNo: null,
      },
    ])
  })

  it('两侧金额不一致时按 outTradeNo 匹配，差异上报本地订单号', () => {
    const result = compareBillWithLocal({
      bill: [billEntry({ totalAmountYuan: '10.00' })],
      local: [localSnapshot({ amountCents: 999 })],
    })
    expect(result).toEqual([
      {
        type: 'AMOUNT_MISMATCH',
        orderNo: 'TL20261215000001',
        localAmountCents: 999,
        channelAmountCents: 1000,
        tradeNo: '2026121522001400001',
      },
    ])
  })

  it('两侧完全一致时无差异', () => {
    expect(compareBillWithLocal({ bill: [billEntry()], local: [localSnapshot()] })).toEqual([])
  })
})

interface Fakes {
  repository: ReconciliationRepository
  startRun: ReturnType<typeof vi.fn>
  completeRun: ReturnType<typeof vi.fn>
  failRun: ReturnType<typeof vi.fn>
  findSuccessfulPayments: ReturnType<typeof vi.fn>
  listDiscrepancies: ReturnType<typeof vi.fn>
}

function makeFakes(local: LocalPaymentSnapshot[] = []): Fakes {
  const startRun = vi.fn(async () => undefined)
  const completeRun = vi.fn(async () => undefined)
  const failRun = vi.fn(async () => undefined)
  const findSuccessfulPayments = vi.fn(async () => local)
  const listDiscrepancies = vi.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 20 }))
  const repository = {
    startRun,
    completeRun,
    failRun,
    findSuccessfulPayments,
    listDiscrepancies,
  } as unknown as ReconciliationRepository
  return { repository, startRun, completeRun, failRun, findSuccessfulPayments, listDiscrepancies }
}

describe('ReconciliationService.run', () => {
  it('MOCK 来源用当日成功支付生成账单并落库，返回按类型计数结果', async () => {
    const local = [
      localSnapshot(),
      localSnapshot({
        orderNo: 'TL20261215000002',
        outTradeNo: 'PAY20261215000002',
        tradeNo: '2026121522001400002',
        amountCents: 3000,
      }),
    ]
    const fakes = makeFakes(local)
    const service = new ReconciliationService(fakes.repository)

    const result = await service.run({ billDate: '2026-12-15', source: 'MOCK' })

    expect(fakes.startRun).toHaveBeenCalledWith(expect.objectContaining({ billDate: '2026-12-15' }))
    expect(fakes.completeRun).toHaveBeenCalledTimes(1)
    const completed = fakes.completeRun.mock.calls[0]?.[0]
    expect(completed.billEntryCount).toBe(2)
    expect(completed.localRecordCount).toBe(2)
    expect(completed.discrepancies).toEqual([])
    expect(result.billDate).toBe('2026-12-15')
    expect(result.billEntryCount).toBe(2)
    expect(result.localRecordCount).toBe(2)
    expect(result.discrepancyCount).toBe(completed.discrepancies.length)
    expect(result.byType).toEqual({
      LOCAL_MISSING: 0,
      CHANNEL_MISSING: 0,
      AMOUNT_MISMATCH: 0,
    })
  })

  it('randomize 开启时 MOCK 来源会产生三类差异', async () => {
    const local = [
      localSnapshot(),
      localSnapshot({
        orderNo: 'TL20261215000002',
        outTradeNo: 'PAY20261215000002',
        tradeNo: '2026121522001400002',
        amountCents: 3000,
      }),
    ]
    const fakes = makeFakes(local)
    const service = new ReconciliationService(fakes.repository)

    const result = await service.run({ billDate: '2026-12-15', source: 'MOCK', randomize: true })

    expect(result.byType.LOCAL_MISSING).toBeGreaterThanOrEqual(1)
    expect(result.byType.CHANNEL_MISSING).toBeGreaterThanOrEqual(1)
    expect(result.byType.AMOUNT_MISMATCH).toBeGreaterThanOrEqual(1)
    expect(result.discrepancyCount).toBe(
      result.byType.LOCAL_MISSING + result.byType.CHANNEL_MISSING + result.byType.AMOUNT_MISMATCH,
    )
  })

  it('执行异常时把批次置为 FAILED 并原样抛出', async () => {
    const fakes = makeFakes()
    const boom = new Error('查询支付流水失败')
    fakes.findSuccessfulPayments.mockRejectedValueOnce(boom)
    const service = new ReconciliationService(fakes.repository)

    await expect(service.run({ billDate: '2026-12-15', source: 'MOCK' })).rejects.toBe(boom)
    expect(fakes.failRun).toHaveBeenCalledTimes(1)
    expect(fakes.completeRun).not.toHaveBeenCalled()
  })
})
