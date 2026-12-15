import type { ProductDto } from '@repo/shared'
import { type UseQueryResult, useQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/api-client'

export const productsQueryKey = ['products'] as const

/** 商品目录改动极少，单独放宽缓存，避免每次回首页都打接口（全局默认 staleTime 为 0）。 */
const PRODUCTS_STALE_TIME_MS = 5 * 60_000

export function useProducts(): UseQueryResult<ProductDto[]> {
  return useQuery({
    queryKey: productsQueryKey,
    queryFn: () => apiGet<ProductDto[]>('products'),
    staleTime: PRODUCTS_STALE_TIME_MS,
  })
}
