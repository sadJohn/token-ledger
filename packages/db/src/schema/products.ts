import { bigint, boolean, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { productTypeEnum } from './enums.js'

// 商品套餐表 products：算力点卡与订阅会员的可售配置
export const products = pgTable('products', {
  // 主键，应用层用 uuidv7 生成后写入
  id: uuid('id').primaryKey(),
  // 商品名称的 i18n 翻译键
  nameKey: text('name_key').notNull(),
  // 商品类型：算力点卡 / 订阅会员
  type: productTypeEnum('type').notNull(),
  // 售价，单位：分（整数，禁止浮点）
  priceCents: bigint('price_cents', { mode: 'number' }).notNull(),
  // POINT_PACK 类型充值发放的积分数量；其他类型为 0
  pointsAmount: bigint('points_amount', { mode: 'number' }).notNull().default(0),
  // SUBSCRIPTION 类型增加的会员有效天数；其他类型为 0
  durationDays: integer('duration_days').notNull().default(0),
  // 是否上架可售
  isActive: boolean('is_active').notNull().default(true),
  // 创建时间（UTC）
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  // 更新时间（UTC），应用层写入时自动刷新
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})
