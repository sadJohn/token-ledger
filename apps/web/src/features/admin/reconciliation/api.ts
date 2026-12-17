import type {
  Paginated,
  ReconciliationDiscrepancyItem,
  ReconciliationQuery,
  ReconciliationRunRequest,
  ReconciliationRunResult,
} from '@repo/shared'
import { apiGet, apiPost } from '@/lib/api-client'

export const adminReconciliationQueryKey = ['admin', 'reconciliation'] as const

export function adminReconciliationDiscrepanciesQueryKey(query: ReconciliationQuery) {
  return [...adminReconciliationQueryKey, 'discrepancies', query] as const
}

export function runReconciliationApi(
  input: ReconciliationRunRequest,
): Promise<ReconciliationRunResult> {
  return apiPost<ReconciliationRunResult>('admin/reconciliation/run', input)
}

export function getReconciliationDiscrepanciesApi(
  query: ReconciliationQuery,
): Promise<Paginated<ReconciliationDiscrepancyItem>> {
  const params = new URLSearchParams({
    page: String(query.page),
    pageSize: String(query.pageSize),
  })
  if (query.billDate) {
    params.set('billDate', query.billDate)
  }
  if (query.type) {
    params.set('type', query.type)
  }

  return apiGet<Paginated<ReconciliationDiscrepancyItem>>(
    `admin/reconciliation/discrepancies?${params.toString()}`,
  )
}
