import type { ReconciliationDiscrepancyItem, ReconciliationDiscrepancyType } from '@repo/shared'
import { centsToYuan } from '@repo/shared'
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

const features = tableFeatures({})
const helper = createColumnHelper<typeof features, ReconciliationDiscrepancyItem>()

/** 差异类型颜色映射：本地漏单/渠道无单/金额不一致分别用琥珀/玫红/橙色系区分。 */
const DISCREPANCY_TYPE_BADGE_CLASS: Record<ReconciliationDiscrepancyType, string> = {
  LOCAL_MISSING: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400',
  CHANNEL_MISSING: 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-400',
  AMOUNT_MISMATCH: 'border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-400',
}

function formatAmount(cents: number | null): string {
  return cents === null ? '—' : `¥${centsToYuan(cents)}`
}

interface DiscrepancyTableProps {
  discrepancies: ReconciliationDiscrepancyItem[]
}

export function DiscrepancyTable({ discrepancies }: DiscrepancyTableProps) {
  const { t } = useTranslation()
  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor('type', {
          header: t('admin.reconcile.type'),
          cell: (info) => {
            const type = info.getValue()
            return (
              <Badge variant="outline" className={DISCREPANCY_TYPE_BADGE_CLASS[type]}>
                {t(`reconcile.type.${type}`)}
              </Badge>
            )
          },
        }),
        helper.accessor('orderNo', {
          header: t('admin.common.order_no'),
          cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span>,
        }),
        helper.accessor('localAmountCents', {
          header: t('admin.reconcile.local_amount'),
          cell: (info) => formatAmount(info.getValue()),
        }),
        helper.accessor('channelAmountCents', {
          header: t('admin.reconcile.channel_amount'),
          cell: (info) => formatAmount(info.getValue()),
        }),
        helper.accessor('tradeNo', {
          header: t('admin.reconcile.trade_no'),
          cell: (info) => {
            const tradeNo = info.getValue()
            return tradeNo ? (
              <span className="font-mono text-xs">{tradeNo}</span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )
          },
        }),
      ]),
    [t],
  )

  const table = useTable({ features, columns, data: discrepancies })

  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id} className="bg-muted/50 hover:bg-muted/50">
              {group.headers.map((header) => (
                <TableHead key={header.id}>
                  {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={columns.length}
                className="py-8 text-center text-muted-foreground"
              >
                {t('admin.common.empty')}
              </TableCell>
            </TableRow>
          ) : (
            table.getRowModel().rows.map((row) => (
              <TableRow key={row.id}>
                {row.getAllCells().map((cell) => (
                  <TableCell key={cell.id}>
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  )
}
