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
  ProductNotFound: 'product.error.not_found',
  OrderNotFound: 'order.error.not_found',
  OrderExpired: 'order.error.expired',
  OrderStatusInvalid: 'order.error.status_invalid',
  OrderNoUnavailable: 'order.error.order_no_unavailable',
  PaymentInitFailed: 'payment.error.init_failed',
} as const

export type MessageKey = (typeof MessageKey)[keyof typeof MessageKey]
