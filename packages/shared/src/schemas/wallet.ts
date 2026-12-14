import { z } from 'zod'

/** 钱包对外 DTO：余额为整数积分，订阅到期时间为 ISO 字符串或 null。 */
export const walletSchema = z.object({
  balance: z.number().int().nonnegative(),
  subscriptionExpiresAt: z.string().nullable(),
})
export type WalletDto = z.infer<typeof walletSchema>

/** 算力扣减入参：正整数，单次上限防止异常大额请求。 */
export const consumePointsSchema = z.object({ points: z.number().int().positive().max(1_000_000) })
export type ConsumePointsInput = z.infer<typeof consumePointsSchema>

/** 算力扣减结果：扣减后的余额与本次扣减点数。 */
export const consumePointsResultSchema = z.object({
  balance: z.number().int().nonnegative(),
  chargedPoints: z.number().int().positive(),
})
export type ConsumePointsResult = z.infer<typeof consumePointsResultSchema>
