import type { PagePayResult } from '@repo/shared'
import { apiPost } from '@/lib/api-client'

export function postPagePayApi(orderNo: string): Promise<PagePayResult> {
  return apiPost<PagePayResult>('payments/alipay/page-pay', { orderNo })
}
