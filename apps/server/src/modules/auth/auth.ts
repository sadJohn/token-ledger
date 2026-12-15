// Better Auth CLI 直接加载本文件时不会经过 main.ts，必须先自行完成 .env 加载，
// 且顺序要先于 @repo/db：client.ts 在模块加载时就要读取 DATABASE_URL
import '../../config/load-env.js'
import { db, schema } from '@repo/db'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { ConfigService } from '../../config/config.service.js'

const config = new ConfigService()

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: 'pg', schema }),
  // 用户表沿用 packages/db 中的 users（表名与模型名都要对齐，否则适配器找不到 schema[model]）
  user: {
    modelName: 'users',
    // 角色由数据库直接维护（应用内不可自助注册为管理员），input: false 禁止通过注册接口写入
    additionalFields: { role: { type: 'string', defaultValue: 'USER', input: false } },
  },
  emailAndPassword: { enabled: true },
  secret: config.get('BETTER_AUTH_SECRET'),
  baseURL: config.get('BETTER_AUTH_URL'),
  // 与 CORS 白名单保持一致，避免浏览器端来源校验失败
  trustedOrigins: config.get('CORS_ORIGINS'),
})
