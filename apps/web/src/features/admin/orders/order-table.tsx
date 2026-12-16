import type { OrderStatus } from '@repo/shared'
import { centsToYuan } from '@repo/shared'
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { orderStatusMessageKey } from '@/features/orders/order-status'
import type { AdminOrderRow } from './api'

const features = tableFeatures({})
const helper = createColumnHelper<typeof features, AdminOrderRow>()

/** 仅已支付或部分退款的订单允许继续发起退款。 */
function canRefund(status: OrderStatus): boolean {
  return status === 'PAID' || status === 'PARTIALLY_REFUNDED'
}

/** 订单状态颜色映射：待支付/支付中/已支付/已关闭/已退款/部分退款用不同色系区分。 */
const ORDER_STATUS_BADGE_CLASS: Record<OrderStatus, string> = {
  PENDING: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400',
  PAYING: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-400',
  PAID: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  CLOSED: 'border-muted-foreground/30 bg-muted text-muted-foreground',
  REFUNDED: 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-400',
  PARTIALLY_REFUNDED: 'border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-400',
}

function formatDateTime(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString() : '—'
}

interface OrderTableProps {
  orders: AdminOrderRow[]
  onRefund: (orderNo: string) => void
}

export function OrderTable({ orders, onRefund }: OrderTableProps) {
  const { t } = useTranslation()
  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor('orderNo', {
          header: t('admin.common.order_no'),
          cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span>,
        }),
        helper.accessor('userEmail', {
          header: t('admin.order.user'),
        }),
        helper.accessor('productNameKey', {
          header: t('admin.order.product'),
          cell: (info) => t(info.getValue()),
        }),
        helper.accessor('amountCents', {
          header: t('admin.common.amount'),
          cell: (info) => `¥${centsToYuan(info.getValue())}`,
        }),
        helper.accessor('status', {
          header: t('admin.common.status'),
          cell: (info) => (
            <Badge variant="outline" className={ORDER_STATUS_BADGE_CLASS[info.getValue()]}>
              {t(orderStatusMessageKey(info.getValue()))}
            </Badge>
          ),
        }),
        helper.accessor('paidAt', {
          header: t('admin.common.paid_at'),
          cell: (info) => formatDateTime(info.getValue()),
        }),
        helper.accessor('refundedAmountCents', {
          header: t('admin.order.refunded_amount'),
          cell: (info) => `¥${centsToYuan(info.getValue())}`,
        }),
        helper.display({
          id: 'actions',
          header: t('admin.common.actions'),
          cell: (info) =>
            canRefund(info.row.original.status) ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onRefund(info.row.original.orderNo)}
              >
                {t('admin.common.refund')}
              </Button>
            ) : null,
        }),
      ]),
    [t, onRefund],
  )

  const table = useTable({ features, columns, data: orders })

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
