import type { CreateOrderInput, OrderDto } from '@repo/shared'
import { apiGet, apiPost } from '@/lib/api-client'

export const orderQueryKey = (orderNo: string) => ['orders', orderNo] as const
export const orderByOutTradeNoQueryKey = (outTradeNo: string) =>
  ['orders', 'out-trade-no', outTradeNo] as const

export function postOrdersApi(input: CreateOrderInput): Promise<OrderDto> {
  return apiPost<OrderDto>('orders', input)
}

export function getOrderApi(orderNo: string): Promise<OrderDto> {
  return apiGet<OrderDto>(`orders/${orderNo}`)
}

/** 支付结果页回跳只带渠道 out_trade_no，由后端经支付流水映射到订单。 */
export function getOrderByOutTradeNoApi(outTradeNo: string): Promise<OrderDto> {
  return apiGet<OrderDto>(`orders/by-out-trade-no/${encodeURIComponent(outTradeNo)}`)
}
