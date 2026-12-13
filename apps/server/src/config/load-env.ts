import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

// 从 import.meta.dirname 上溯 4 层定位仓库根目录（src/config 与 dist/config 层级一致），
// 存在 .env 则加载；不存在时静默跳过，兼容仅注入环境变量的部署环境。
const envPath = resolve(import.meta.dirname, '../../../../.env')

if (existsSync(envPath)) {
  process.loadEnvFile(envPath)
}
