import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'

const connectionString = process.env.DATABASE_URL

if (!connectionString) {
  throw new Error('DATABASE_URL 未设置，无法建立数据库连接')
}

export const pool = new Pool({ connectionString })

// drizzle 1.0 起首个参数改为配置对象，必须显式传 client，否则会新建一个无配置的连接池
export const db: NodePgDatabase = drizzle({ client: pool })

export type Database = typeof db
