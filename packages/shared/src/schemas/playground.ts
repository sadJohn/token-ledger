import { z } from 'zod'

/** Prompt Playground 入参：模拟对话提示词、本次消耗算力点与客户端幂等键。 */
export const playgroundRequestSchema = z.object({
  prompt: z.string().min(1).max(2000),
  points: z.number().int().positive().max(1_000_000),
  // 一次用户提交意图对应一个键；重试/误连点复用同键，服务端据此去重不重复扣费
  idempotencyKey: z.string().trim().min(8).max(64),
})
export type PlaygroundRequest = z.infer<typeof playgroundRequestSchema>

/** Prompt Playground 结果：replyKey 由前端按当前语言渲染，后端不硬编码文案。 */
export const playgroundResultSchema = z.object({
  replyKey: z.string(),
  balance: z.number().int().nonnegative(),
  chargedPoints: z.number().int().positive(),
})
export type PlaygroundResult = z.infer<typeof playgroundResultSchema>
