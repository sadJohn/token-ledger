/**
 * 业务状态码。使用字符串常量而非数字，便于前端 i18n 映射与日志检索。
 */
export const ErrorCode = {
  Success: 'SUCCESS',
  InternalError: 'INTERNAL_ERROR',
  ValidationError: 'VALIDATION_ERROR',
  PayloadTooLarge: 'PAYLOAD_TOO_LARGE',
  Unauthorized: 'UNAUTHORIZED',
  Forbidden: 'FORBIDDEN',
  NotFound: 'NOT_FOUND',
} as const

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode]
