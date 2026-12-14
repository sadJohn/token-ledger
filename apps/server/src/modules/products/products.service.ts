import { Injectable } from '@nestjs/common'
import type { ProductDto } from '@repo/shared'
import type { ProductEntity } from './products.repository.js'
import { ProductsRepository } from './products.repository.js'

/** 只保留售卖所需字段，不向前端泄露 isActive 与时间戳。 */
export function toProductDto(row: ProductEntity): ProductDto {
  return {
    id: row.id,
    nameKey: row.nameKey,
    type: row.type,
    priceCents: row.priceCents,
    pointsAmount: row.pointsAmount,
    durationDays: row.durationDays,
  }
}

@Injectable()
export class ProductsService {
  constructor(private readonly repository: ProductsRepository) {}

  async listActive(): Promise<ProductDto[]> {
    const rows = await this.repository.listActive()
    return rows.map(toProductDto)
  }

  async findActiveById(id: string): Promise<ProductDto | null> {
    const row = await this.repository.findActiveById(id)
    return row ? toProductDto(row) : null
  }
}
