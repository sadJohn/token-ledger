import type { ApiResponse } from '@repo/shared'

interface ApiErrorOptions {
  /** 业务状态码，对应统一信封的 code */
  code: string
  /** 国际化 Key，前端可用本地语言包二次翻译 */
  messageKey: string
  /** HTTP 状态码，便于调用方区分网络层与业务层失败 */
  status: number
  /** 原始响应信封，缺失时为 null */
  body?: ApiResponse<unknown>
}

/**
 * 统一的接口错误类型：非 2xx 与业务失败都收敛到它，
 * 前端拦截器据此弹 toast，并可通过 messageKey 走 i18next 本地文案。
 */
export class ApiError extends Error {
  readonly code: string
  readonly messageKey: string
  readonly status: number
  readonly body: ApiResponse<unknown> | null

  constructor(message: string, options: ApiErrorOptions) {
    super(message)
    this.name = 'ApiError'
    this.code = options.code
    this.messageKey = options.messageKey
    this.status = options.status
    this.body = options.body ?? null
  }
}
