import './load-env.js'
import { seedProducts } from './seed-data.js'

// client.ts 在模块加载时就读取 DATABASE_URL，必须等 .env 载入后再动态导入；
// 静态导入会被 ESM 提升到 loadEnvFile 之前执行。
const { db, pool } = await import('./client.js')
const { products } = await import('./schema/products.js')

for (const item of seedProducts) {
  const { id, ...rest } = item
  // 固定主键 + onConflictDoUpdate：重复执行只刷新配置，不会产生重复商品
  await db.insert(products).values(item).onConflictDoUpdate({ target: products.id, set: rest })
}

console.log(`商品 seed 完成，共写入 ${seedProducts.length} 条`)

await pool.end()
