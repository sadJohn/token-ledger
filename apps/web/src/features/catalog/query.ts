import type { ProductDto } from '@repo/shared'
import { type UseQueryResult, useQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/api-client'

export const productsQueryKey = ['products'] as const

export function useProducts(): UseQueryResult<ProductDto[]> {
  return useQuery({
    queryKey: productsQueryKey,
    queryFn: () => apiGet<ProductDto[]>('products'),
  })
}
