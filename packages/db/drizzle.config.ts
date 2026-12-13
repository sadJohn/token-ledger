import { defineConfig } from 'drizzle-kit'

process.loadEnvFile('../../.env')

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
