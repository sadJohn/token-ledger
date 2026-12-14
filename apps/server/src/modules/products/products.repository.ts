import { Injectable } from '@nestjs/common'
import { db, products } from '@repo/db'
import { and, asc, eq } from 'drizzle-orm'

export type ProductEntity = typeof products.$inferSelect

/** 商品数据访问层：只暴露上架商品的查询，未上架商品对外完全不可见。 */
@Injectable()
export class ProductsRepository {
  async listActive(): Promise<ProductEntity[]> {
    return (
      db
        .select()
        .from(products)
        .where(eq(products.isActive, true))
        // 按上架时间升序；id（uuid v7，时间有序）作为唯一次级键，避免同批写入时顺序不确定
        .orderBy(asc(products.createdAt), asc(products.id))
    )
  }

  async findActiveById(id: string): Promise<ProductEntity | null> {
    const rows = await db
      .select()
      .from(products)
      .where(and(eq(products.id, id), eq(products.isActive, true)))
      .limit(1)

    return rows[0] ?? null
  }
}
