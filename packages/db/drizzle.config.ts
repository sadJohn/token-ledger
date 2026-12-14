import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'drizzle-kit'

// 用文件位置定位仓库根 .env，避免从不同 cwd 执行时读不到配置。
// 此处不复用 src/load-env.ts：drizzle-kit 用自己的打包器加载配置，跨目录的相对 `.js` 导入不可靠。
const envPath = fileURLToPath(new URL('../../.env', import.meta.url))

if (existsSync(envPath)) {
  process.loadEnvFile(envPath)
}

const url = process.env.DATABASE_URL

if (!url) {
  throw new Error('DATABASE_URL 未设置，无法生成或执行迁移')
}

export default defineConfig({
  schema: './src/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: { url },
})
