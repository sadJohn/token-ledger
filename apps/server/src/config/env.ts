import { z } from 'zod'

/**
 * 环境变量契约。应用启动即校验，缺失或类型错误直接抛错阻断启动，
 * 避免错误配置拖到运行期才暴露。
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  // Phase 1 起必填：packages/db 建立连接池与 drizzle-kit 迁移都依赖它
  DATABASE_URL: z.url(),
  // Phase 1 起必填：Redis 承担单号序列、并发锁与队列
  REDIS_URL: z.url(),
  // Better Auth 会话签名密钥，长度不足 32 字符会导致签名强度不足
  BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET 至少需要 32 个字符'),
  // Better Auth 对外基础地址，用于生成回调与校验来源
  BETTER_AUTH_URL: z.url(),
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
  // 支付宝沙箱应用 ID（开放平台应用唯一标识）
  ALIPAY_APP_ID: z.string().min(1),
  // 支付宝网关地址，沙箱为 https://openapi-sandbox.dl.alipaydev.com/gateway.do
  ALIPAY_GATEWAY: z.url(),
  // 应用私钥（RSA2），多行 PEM 在环境变量中用字面量 \n 书写，由 AlipayService 还原
  ALIPAY_PRIVATE_KEY: z.string().min(1),
  // 支付宝公钥（RSA2），用于回调与响应验签
  ALIPAY_PUBLIC_KEY: z.string().min(1),
  // 异步回调地址，必须是支付宝可访问的公网地址
  ALIPAY_NOTIFY_URL: z.url(),
  // 支付完成后浏览器回跳地址（前端支付结果页）
  ALIPAY_RETURN_URL: z.url(),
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
