import type { ReconciliationDiscrepancyType } from '@repo/shared'
import { reconciliationDiscrepancyTypeSchema } from '@repo/shared'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

export interface DiscrepancyChartDatum {
  type: ReconciliationDiscrepancyType
  label: `reconcile.type.${ReconciliationDiscrepancyType}`
  count: number
}

/** 固定按三类差异输出图表数据，缺失类型补 0，label 返回 i18n key 供组件翻译。 */
export function toChartData(
  byType: Record<ReconciliationDiscrepancyType, number>,
): DiscrepancyChartDatum[] {
  return reconciliationDiscrepancyTypeSchema.options.map((type) => ({
    type,
    label: `reconcile.type.${type}`,
    count: byType[type] ?? 0,
  }))
}

interface DiscrepancyChartProps {
  byType: Record<ReconciliationDiscrepancyType, number>
}

export function DiscrepancyChart({ byType }: DiscrepancyChartProps) {
  const { t } = useTranslation()
  const data = useMemo(
    () => toChartData(byType).map((item) => ({ ...item, label: t(item.label) })),
    [byType, t],
  )

  return (
    <div className="h-64 w-full rounded-md border p-4">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={12} />
          <Tooltip />
          <Bar dataKey="count" fill="#3b82f6" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
