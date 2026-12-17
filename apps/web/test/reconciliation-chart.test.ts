import type { ReconciliationDiscrepancyType } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import { toChartData } from '@/features/admin/reconciliation/discrepancy-chart'

describe('toChartData', () => {
  it('固定返回三类，缺失类型补 0，顺序与 i18n label 固定', () => {
    const partial = { LOCAL_MISSING: 2 } as Record<ReconciliationDiscrepancyType, number>

    expect(toChartData(partial)).toEqual([
      { type: 'LOCAL_MISSING', label: 'reconcile.type.LOCAL_MISSING', count: 2 },
      { type: 'CHANNEL_MISSING', label: 'reconcile.type.CHANNEL_MISSING', count: 0 },
      { type: 'AMOUNT_MISMATCH', label: 'reconcile.type.AMOUNT_MISMATCH', count: 0 },
    ])
  })

  it('三类计数齐全时保持 LOCAL_MISSING / CHANNEL_MISSING / AMOUNT_MISMATCH 顺序', () => {
    const byType: Record<ReconciliationDiscrepancyType, number> = {
      LOCAL_MISSING: 1,
      CHANNEL_MISSING: 3,
      AMOUNT_MISMATCH: 2,
    }

    expect(toChartData(byType).map((item) => [item.type, item.count])).toEqual([
      ['LOCAL_MISSING', 1],
      ['CHANNEL_MISSING', 3],
      ['AMOUNT_MISMATCH', 2],
    ])
  })
})
