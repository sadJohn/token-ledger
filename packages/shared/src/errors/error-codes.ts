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
  ProductNotFound: 'PRODUCT_NOT_FOUND',
  OrderNotFound: 'ORDER_NOT_FOUND',
  OrderExpired: 'ORDER_EXPIRED',
  OrderStatusInvalid: 'ORDER_STATUS_INVALID',
  OrderNoUnavailable: 'ORDER_NO_UNAVAILABLE',
  PaymentInitFailed: 'PAYMENT_INIT_FAILED',
  InsufficientBalance: 'INSUFFICIENT_BALANCE',
  PaymentAmountMismatch: 'PAYMENT_AMOUNT_MISMATCH',
  PaymentAppIdMismatch: 'PAYMENT_APP_ID_MISMATCH',
  PaymentSignInvalid: 'PAYMENT_SIGN_INVALID',
  PaymentStatusNotPayable: 'PAYMENT_STATUS_NOT_PAYABLE',
  RefundNotFound: 'REFUND_NOT_FOUND',
  RefundAmountInvalid: 'REFUND_AMOUNT_INVALID',
  RefundExceedsRefundable: 'REFUND_EXCEEDS_REFUNDABLE',
  RefundStatusInvalid: 'REFUND_STATUS_INVALID',
  RefundChannelFailed: 'REFUND_CHANNEL_FAILED',
  ReconcileBillInvalid: 'RECONCILE_BILL_INVALID',
  ReconcileRunNotFound: 'RECONCILE_RUN_NOT_FOUND',
} as const

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode]
