import type { AdminOrderListQuery, OrderStatus, Paginated } from '@repo/shared'
import { apiGet } from '@/lib/api-client'

/** 管理端订单列表行，字段与 server 的 OrdersRepository.listForAdmin 返回一一对应。 */
export interface AdminOrderRow {
  orderNo: string
  userEmail: string
  productNameKey: string
  amountCents: number
  status: OrderStatus
  paidAt: string | null
  createdAt: string
  refundedAmountCents: number
}

export const adminOrdersQueryKey = ['admin', 'orders'] as const

export function adminOrdersListQueryKey(query: AdminOrderListQuery) {
  return [...adminOrdersQueryKey, query] as const
}

export function getAdminOrdersApi(query: AdminOrderListQuery): Promise<Paginated<AdminOrderRow>> {
  const params = new URLSearchParams({
    page: String(query.page),
    pageSize: String(query.pageSize),
  })
  if (query.orderNo) {
    params.set('orderNo', query.orderNo)
  }
  if (query.status) {
    params.set('status', query.status)
  }

  return apiGet<Paginated<AdminOrderRow>>(`admin/orders?${params.toString()}`)
}
