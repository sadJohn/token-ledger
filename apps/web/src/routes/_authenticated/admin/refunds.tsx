import type { RefundListQuery } from '@repo/shared'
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
  adminRefundsListQueryKey,
  getRefundsApi,
  type RefundListItem,
} from '@/features/admin/refunds/api'
import { RefundTable } from '@/features/admin/refunds/refund-table'

const PAGE_SIZE = 20
const EMPTY_REFUNDS: RefundListItem[] = []

export const Route = createFileRoute('/_authenticated/admin/refunds')({
  validateSearch: (search: Record<string, unknown>): { orderNo?: string } => {
    const orderNo = typeof search.orderNo === 'string' ? search.orderNo.trim() : ''
    return orderNo ? { orderNo } : {}
  },
  component: AdminRefundsPage,
})

function AdminRefundsPage() {
  const { t } = useTranslation()
  const search = Route.useSearch()
  const [page, setPage] = useState(1)
  const [orderNoInput, setOrderNoInput] = useState(search.orderNo ?? '')
  const [orderNo, setOrderNo] = useState(search.orderNo ?? '')

  useEffect(() => {
    const next = search.orderNo ?? ''
    setOrderNoInput(next)
    setOrderNo(next)
    setPage(1)
  }, [search.orderNo])

  const query: RefundListQuery = {
    page,
    pageSize: PAGE_SIZE,
    ...(orderNo ? { orderNo } : {}),
  }
  const refundsQuery = useQuery({
    queryKey: adminRefundsListQueryKey(query),
    queryFn: () => getRefundsApi(query),
    placeholderData: keepPreviousData,
  })

  useEffect(() => {
    if (refundsQuery.error) {
      toast.error(refundsQuery.error.message)
    }
  }, [refundsQuery.error])

  const total = refundsQuery.data?.total ?? 0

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
      void refundsQuery.refetch()
    }
  }

  return (
    <section className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">{t('admin.refund.title')}</h1>

      <form className="flex flex-wrap items-end gap-3" onSubmit={handleSearch}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="admin-refund-order-no">{t('admin.common.order_no')}</Label>
          <ClearableInput
            id="admin-refund-order-no"
            value={orderNoInput}
            placeholder={t('admin.refund.order_no_placeholder')}
            onValueChange={setOrderNoInput}
            onClear={() => {
              setOrderNo('')
              setPage(1)
            }}
          />
        </div>
        <Button type="submit" disabled={refundsQuery.isFetching}>
          {refundsQuery.isFetching ? (
            <LoaderCircleIcon className="animate-spin" aria-label={t('common.loading')} />
          ) : (
            t('admin.common.search')
          )}
        </Button>
      </form>

      {refundsQuery.isPending ? (
        <p className="text-muted-foreground">{t('common.loading')}</p>
      ) : (
        <div className={refundsQuery.isFetching ? 'opacity-60 transition-opacity' : undefined}>
          <RefundTable refunds={refundsQuery.data?.items ?? EMPTY_REFUNDS} />
        </div>
      )}

      <TablePagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
    </section>
  )
}
