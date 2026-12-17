import type {
  ReconciliationDiscrepancyItem,
  ReconciliationDiscrepancyType,
  ReconciliationQuery,
  ReconciliationRunResult,
} from '@repo/shared'
import { reconciliationDiscrepancyTypeSchema } from '@repo/shared'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { LoaderCircleIcon } from 'lucide-react'
import { type SubmitEvent, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { TablePagination } from '@/components/table-pagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  adminReconciliationDiscrepanciesQueryKey,
  adminReconciliationQueryKey,
  getReconciliationDiscrepanciesApi,
  runReconciliationApi,
} from '@/features/admin/reconciliation/api'
import { DiscrepancyChart } from '@/features/admin/reconciliation/discrepancy-chart'
import { DiscrepancyTable } from '@/features/admin/reconciliation/discrepancy-table'

const PAGE_SIZE = 20
const DAY_MS = 86_400_000
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000
const EMPTY_DISCREPANCIES: ReconciliationDiscrepancyItem[] = []
const EMPTY_BY_TYPE: Record<ReconciliationDiscrepancyType, number> = {
  LOCAL_MISSING: 0,
  CHANNEL_MISSING: 0,
  AMOUNT_MISMATCH: 0,
}

/** 东八区「昨天」账单日期，与定时任务口径保持一致。 */
function defaultBillDate(): string {
  return new Date(Date.now() + SHANGHAI_OFFSET_MS - DAY_MS).toISOString().slice(0, 10)
}

export const Route = createFileRoute('/_authenticated/admin/reconciliation')({
  component: AdminReconciliationPage,
})

function AdminReconciliationPage() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [billDate, setBillDate] = useState(defaultBillDate)
  const [randomize, setRandomize] = useState(false)
  const [appliedBillDate, setAppliedBillDate] = useState(defaultBillDate)
  const [type, setType] = useState<ReconciliationDiscrepancyType | ''>('')
  const [page, setPage] = useState(1)
  const [runResult, setRunResult] = useState<ReconciliationRunResult | null>(null)

  const runMutation = useMutation({
    mutationFn: runReconciliationApi,
    onSuccess: async (result) => {
      setRunResult(result)
      setAppliedBillDate(result.billDate)
      setPage(1)
      toast.success(t('admin.reconcile.run_success'))
      await queryClient.invalidateQueries({ queryKey: adminReconciliationQueryKey })
    },
    onError: (error) => {
      toast.error(error.message)
    },
  })

  const query: ReconciliationQuery = {
    page,
    pageSize: PAGE_SIZE,
    billDate: appliedBillDate,
    ...(type ? { type } : {}),
  }
  const discrepanciesQuery = useQuery({
    queryKey: adminReconciliationDiscrepanciesQueryKey(query),
    queryFn: () => getReconciliationDiscrepanciesApi(query),
    placeholderData: keepPreviousData,
  })

  useEffect(() => {
    if (discrepanciesQuery.error) {
      toast.error(discrepanciesQuery.error.message)
    }
  }, [discrepanciesQuery.error])

  const total = discrepanciesQuery.data?.total ?? 0

  function handleRun(event: SubmitEvent<HTMLFormElement>): void {
    event.preventDefault()
    runMutation.mutate({ billDate, source: 'MOCK', randomize })
  }

  return (
    <section className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">{t('admin.reconcile.title')}</h1>

      <form className="flex flex-wrap items-end gap-3" onSubmit={handleRun}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="admin-reconcile-bill-date">{t('admin.reconcile.bill_date')}</Label>
          <Input
            id="admin-reconcile-bill-date"
            type="date"
            className="w-48"
            value={billDate}
            onChange={(event) => setBillDate(event.target.value)}
          />
        </div>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input
            id="admin-reconcile-randomize"
            type="checkbox"
            className="h-4 w-4 accent-primary"
            checked={randomize}
            onChange={(event) => setRandomize(event.target.checked)}
          />
          {t('admin.reconcile.randomize')}
        </label>
        <Button type="submit" disabled={runMutation.isPending || !billDate}>
          {runMutation.isPending ? (
            <LoaderCircleIcon className="animate-spin" aria-label={t('common.loading')} />
          ) : (
            t('admin.reconcile.run')
          )}
        </Button>
      </form>

      {runResult ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-md border p-4">
            <p className="text-sm text-muted-foreground">{t('admin.reconcile.bill_entry_count')}</p>
            <p className="mt-1 text-2xl font-semibold">{runResult.billEntryCount}</p>
          </div>
          <div className="rounded-md border p-4">
            <p className="text-sm text-muted-foreground">
              {t('admin.reconcile.local_record_count')}
            </p>
            <p className="mt-1 text-2xl font-semibold">{runResult.localRecordCount}</p>
          </div>
          <div className="rounded-md border p-4">
            <p className="text-sm text-muted-foreground">
              {t('admin.reconcile.discrepancy_count')}
            </p>
            <p className="mt-1 text-2xl font-semibold">{runResult.discrepancyCount}</p>
          </div>
        </div>
      ) : null}

      <DiscrepancyChart byType={runResult?.byType ?? EMPTY_BY_TYPE} />

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="admin-reconcile-type">{t('admin.reconcile.type')}</Label>
          <select
            id="admin-reconcile-type"
            value={type}
            className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            onChange={(event) => {
              setType(event.target.value as ReconciliationDiscrepancyType | '')
              setPage(1)
            }}
          >
            <option value="">{t('admin.reconcile.all_types')}</option>
            {reconciliationDiscrepancyTypeSchema.options.map((option) => (
              <option key={option} value={option}>
                {t(`reconcile.type.${option}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {discrepanciesQuery.isPending ? (
        <p className="text-muted-foreground">{t('common.loading')}</p>
      ) : (
        <div
          className={discrepanciesQuery.isFetching ? 'opacity-60 transition-opacity' : undefined}
        >
          <DiscrepancyTable discrepancies={discrepanciesQuery.data?.items ?? EMPTY_DISCREPANCIES} />
        </div>
      )}

      <TablePagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
    </section>
  )
}
