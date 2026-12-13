import { z } from 'zod'

/**
 * 环境变量契约。应用启动即校验，缺失或类型错误直接抛错阻断启动，
 * 避免错误配置拖到运行期才暴露。
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  // 尚未接入 db / redis 模块，暂为可选；对应模块落地后再改为必填
  DATABASE_URL: z.string().url().optional(),
  REDIS_URL: z.string().url().optional(),
  // 允许的跨域来源，逗号分隔；留空时开发环境放行所有、生产环境默认关闭跨域
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    ),
})

export type Env = z.infer<typeof envSchema>

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  const detail = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ')
  throw new Error(`环境变量校验失败: ${detail}`)
}

export const env: Env = parsed.data
