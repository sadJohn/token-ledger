import type { AdminOrderListQuery, OrderStatus } from '@repo/shared'
import { orderStatusSchema } from '@repo/shared'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { LoaderCircleIcon } from 'lucide-react'
import { type SubmitEvent, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ClearableInput } from '@/components/clearable-input'
import { TablePagination } from '@/components/table-pagination'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  type AdminOrderRow,
  adminOrdersListQueryKey,
  getAdminOrdersApi,
} from '@/features/admin/orders/api'
import { OrderTable } from '@/features/admin/orders/order-table'
import { RefundDialog } from '@/features/admin/refunds/refund-dialog'
import { orderStatusMessageKey } from '@/features/orders/order-status'

const PAGE_SIZE = 20
const EMPTY_ORDERS: AdminOrderRow[] = []

export const Route = createFileRoute('/_authenticated/admin/orders')({
  component: AdminOrdersPage,
})

function AdminOrdersPage() {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const [orderNoInput, setOrderNoInput] = useState('')
  const [orderNo, setOrderNo] = useState('')
  const [status, setStatus] = useState<OrderStatus | ''>('')
  const [selectedOrderNo, setSelectedOrderNo] = useState<string | null>(null)

  const query: AdminOrderListQuery = {
    page,
    pageSize: PAGE_SIZE,
    ...(orderNo ? { orderNo } : {}),
    ...(status ? { status } : {}),
  }
  const ordersQuery = useQuery({
    queryKey: adminOrdersListQueryKey(query),
    queryFn: () => getAdminOrdersApi(query),
    placeholderData: keepPreviousData,
  })

  useEffect(() => {
    if (ordersQuery.error) {
      toast.error(ordersQuery.error.message)
    }
  }, [ordersQuery.error])

  const total = ordersQuery.data?.total ?? 0

  function handleSearch(event: SubmitEvent<HTMLFormElement>): void {
    event.preventDefault()
    const nextOrderNo = orderNoInput.trim()
    const sameQuery = nextOrderNo === orderNo && page === 1
    setOrderNo(nextOrderNo)
    if (page !== 1) {
      setPage(1)
    }
    // 条件未变化时 queryKey 不变不会自动请求，点击查询需显式重新拉取
    if (sameQuery) {
      void ordersQuery.refetch()
    }
  }

  return (
    <section className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">{t('admin.order.title')}</h1>

      <form className="flex flex-wrap items-end gap-3" onSubmit={handleSearch}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="admin-order-no">{t('admin.common.order_no')}</Label>
          <ClearableInput
            id="admin-order-no"
            value={orderNoInput}
            placeholder={t('admin.order.order_no_placeholder')}
            onValueChange={setOrderNoInput}
            onClear={() => {
              setOrderNo('')
              setPage(1)
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="admin-order-status">{t('admin.common.status')}</Label>
          <select
            id="admin-order-status"
            value={status}
            className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            onChange={(event) => {
              setStatus(event.target.value as OrderStatus | '')
              setPage(1)
            }}
          >
            <option value="">{t('admin.common.all_statuses')}</option>
            {orderStatusSchema.options.map((option) => (
              <option key={option} value={option}>
                {t(orderStatusMessageKey(option))}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" disabled={ordersQuery.isFetching}>
          {ordersQuery.isFetching ? (
            <LoaderCircleIcon className="animate-spin" aria-label={t('common.loading')} />
          ) : (
            t('admin.common.search')
          )}
        </Button>
      </form>

      {ordersQuery.isPending ? (
        <p className="text-muted-foreground">{t('common.loading')}</p>
      ) : (
        <div className={ordersQuery.isFetching ? 'opacity-60 transition-opacity' : undefined}>
          <OrderTable
            orders={ordersQuery.data?.items ?? EMPTY_ORDERS}
            onRefund={setSelectedOrderNo}
          />
        </div>
      )}

      <TablePagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />

      <RefundDialog
        key={selectedOrderNo ?? 'closed'}
        orderNo={selectedOrderNo}
        open={selectedOrderNo !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedOrderNo(null)
          }
        }}
      />
    </section>
  )
}
