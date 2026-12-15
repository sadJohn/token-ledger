import type { PlaygroundRequest, PlaygroundResult, WalletDto } from '@repo/shared'
import { type UseQueryResult, useQuery } from '@tanstack/react-query'
import { apiGet, apiPost } from '@/lib/api-client'

export const walletQueryKey = ['wallet'] as const

export function useWallet(enabled: boolean): UseQueryResult<WalletDto> {
  return useQuery({
    queryKey: walletQueryKey,
    queryFn: () => apiGet<WalletDto>('wallet'),
    enabled,
  })
}

export function postPlaygroundCompletionsApi(input: PlaygroundRequest): Promise<PlaygroundResult> {
  return apiPost<PlaygroundResult>('playground/completions', input)
}
