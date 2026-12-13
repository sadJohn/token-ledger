import { z } from 'zod'

/** 标准分页数据体的 Zod Schema，用于响应校验或 OpenAPI 生成。 */
export const paginatedSchema = <T extends z.ZodTypeAny>(itemSchema: T) =>
  z.object({
    items: z.array(itemSchema),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
  })

/** 统一响应结构的 Zod Schema，data 通过传入的 schema 描述具体业务数据。 */
export const apiResponseSchema = <T extends z.ZodTypeAny>(dataSchema: T) =>
  z.object({
    code: z.string(),
    messageKey: z.string(),
    message: z.string(),
    data: dataSchema,
    timestamp: z.number().int().nonnegative(),
  })
