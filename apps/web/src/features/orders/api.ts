import type { CreateOrderInput, OrderDto } from '@repo/shared'
import { apiGet, apiPost } from '@/lib/api-client'

export const orderQueryKey = (orderNo: string) => ['orders', orderNo] as const

export function createOrder(input: CreateOrderInput): Promise<OrderDto> {
  return apiPost<OrderDto>('orders', input)
}

export function getOrder(orderNo: string): Promise<OrderDto> {
  return apiGet<OrderDto>(`orders/${orderNo}`)
}
