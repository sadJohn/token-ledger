import { boolean, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { userRoleEnum } from './enums.js'

/**
 * 用户表 users：按 Better Auth 约定定义字段，主键为其自身生成的字符串 ID。
 * 应用层负责用 uuidv7 生成业务表主键，用户 ID 由 Better Auth 管理。
 */
export const users = pgTable('users', {
  // Better Auth 生成的用户 ID（字符串，非 uuid）
  id: text('id').primaryKey(),
  // 展示名称
  name: text('name').notNull(),
  // 登录邮箱，全局唯一
  email: text('email').notNull().unique(),
  // 邮箱是否已完成验证
  emailVerified: boolean('email_verified').notNull().default(false),
  // 头像地址，可为空
  image: text('image'),
  // 用户角色：USER 普通用户，ADMIN 管理员（管理后台退款与对账）
  role: userRoleEnum('role').notNull().default('USER'),
  // 创建时间（UTC）
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  // 更新时间（UTC），应用层写入时自动刷新
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})
