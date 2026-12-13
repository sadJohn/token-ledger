/**
 * 国际化翻译 Key。后端据 Accept-Language 翻译为 message，前端可用同 Key 二次覆盖文案。
 */
export const MessageKey = {
  Success: 'common.ok',
  InternalError: 'common.internal_error',
  ValidationError: 'common.validation_error',
  PayloadTooLarge: 'common.payload_too_large',
  Unauthorized: 'common.unauthorized',
  Forbidden: 'common.forbidden',
  NotFound: 'common.not_found',
} as const

export type MessageKey = (typeof MessageKey)[keyof typeof MessageKey]
