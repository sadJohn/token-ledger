import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// 与 drizzle.config.ts 一致：按文件位置定位仓库根 .env，不依赖 cwd
const envPath = fileURLToPath(new URL('../../../.env', import.meta.url))

if (existsSync(envPath)) {
  process.loadEnvFile(envPath)
}
