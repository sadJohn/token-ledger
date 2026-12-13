import type { PaginationQuery } from '../schemas/pagination.js'
import type { Paginated } from '../types/response.js'

/** 把 1-based 分页参数转换为 SQL 的 limit/offset。 */
export function toOffsetPagination(query: PaginationQuery): { limit: number; offset: number } {
  return { limit: query.pageSize, offset: (query.page - 1) * query.pageSize }
}

/** 组装标准分页响应体，与 Paginated<T> 对齐。 */
export function paginate<T>(items: T[], total: number, query: PaginationQuery): Paginated<T> {
  return { items, total, page: query.page, pageSize: query.pageSize }
}
