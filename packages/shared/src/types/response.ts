/**
 * 统一响应结构：所有 RESTful 接口经全局拦截器包装后均为该形态。
 * code / messageKey 供前端做 i18n 映射与逻辑判断，message 为后端按 Accept-Language 翻译后的文本。
 */
export interface ApiResponse<T = unknown> {
  code: string
  messageKey: string
  message: string
  data: T
  timestamp: number
}

/** 标准分页数据体，位于 ApiResponse.data 内。 */
export interface Paginated<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

/** 字段级校验错误，随 400 响应放在 ApiResponse.data 中。 */
export interface ValidationIssue {
  /** 字段路径，如 ['items', '0', 'quantity'] */
  path: string[]
  /** 前端可二次翻译的 i18n Key */
  messageKey: string
  /** 后端按 Accept-Language 翻译后的可读文案 */
  message: string
}

/** 校验失败时的 data 结构。 */
export interface ValidationErrorData {
  issues: ValidationIssue[]
}
