import type { RefundStatus } from '@repo/shared'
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
import type { RefundListItem } from './api'

const features = tableFeatures({})
const helper = createColumnHelper<typeof features, RefundListItem>()

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString()
}

function refundStatusMessageKey(status: RefundStatus): `admin.refund.status.${RefundStatus}` {
  return `admin.refund.status.${status}`
}

/** 退款状态颜色映射：处理中/成功/失败分别用蓝/绿/红色系区分。 */
const REFUND_STATUS_BADGE_CLASS: Record<RefundStatus, string> = {
  PROCESSING: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-400',
  SUCCESS: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  FAILED: 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-400',
}

interface RefundTableProps {
  refunds: RefundListItem[]
}

export function RefundTable({ refunds }: RefundTableProps) {
  const { t } = useTranslation()
  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor('refundNo', {
          header: t('admin.refund.refund_no'),
          cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span>,
        }),
        helper.accessor('orderNo', {
          header: t('admin.common.order_no'),
          cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span>,
        }),
        helper.accessor('refundAmountCents', {
          header: t('admin.common.amount'),
          cell: (info) => `¥${centsToYuan(info.getValue())}`,
        }),
        helper.accessor('status', {
          header: t('admin.common.status'),
          cell: (info) => (
            <Badge variant="outline" className={REFUND_STATUS_BADGE_CLASS[info.getValue()]}>
              {t(refundStatusMessageKey(info.getValue()))}
            </Badge>
          ),
        }),
        helper.accessor('createdAt', {
          header: t('admin.common.created_at'),
          cell: (info) => formatDateTime(info.getValue()),
        }),
      ]),
    [t],
  )

  const table = useTable({ features, columns, data: refunds })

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
