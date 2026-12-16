import type {
  Paginated,
  RefundableQuote,
  RefundListQuery,
  RefundRequest,
  RefundResult,
  RefundStatus,
} from '@repo/shared'
import { apiGet, apiPost } from '@/lib/api-client'

/** 管理端退款单列表行，字段与 server 的 RefundsRepository.listRefunds 返回一一对应。 */
export interface RefundListItem {
  refundNo: string
  orderNo: string
  refundAmountCents: number
  status: RefundStatus
  reason: string | null
  createdAt: string
}

export const adminRefundsQueryKey = ['admin', 'refunds'] as const

export function adminRefundsListQueryKey(query: RefundListQuery) {
  return [...adminRefundsQueryKey, query] as const
}

export function adminRefundableQueryKey(orderNo: string) {
  return [...adminRefundsQueryKey, 'refundable', orderNo] as const
}

export function postRefundApi(input: RefundRequest): Promise<RefundResult> {
  return apiPost<RefundResult>('admin/refunds', input)
}

export function getRefundableApi(orderNo: string): Promise<RefundableQuote> {
  return apiGet<RefundableQuote>(`admin/orders/${encodeURIComponent(orderNo)}/refundable`)
}

export function getRefundsApi(query: RefundListQuery): Promise<Paginated<RefundListItem>> {
  const params = new URLSearchParams({
    page: String(query.page),
    pageSize: String(query.pageSize),
  })
  if (query.orderNo) {
    params.set('orderNo', query.orderNo)
  }

  return apiGet<Paginated<RefundListItem>>(`admin/refunds?${params.toString()}`)
}
