import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

// 从 import.meta.dirname 上溯 3 层定位仓库根目录（src 与 dist 层级一致），不依赖 cwd；
// .env 不存在时静默跳过，兼容仅注入环境变量的部署环境。
// 与 apps/server/src/config/load-env.ts 各保留一份：db 不能反向依赖 apps，
// 放进零业务依赖的 packages/shared 也不合适。
const envPath = resolve(import.meta.dirname, '../../../.env')

if (existsSync(envPath)) {
  process.loadEnvFile(envPath)
}
