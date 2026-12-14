export type Language = 'zh-CN' | 'en-US'

export const DEFAULT_LANGUAGE: Language = 'zh-CN'

/**
 * 后端语言包。业务模块新增 messageKey 时在此补充对应翻译，缺失时回退默认语言。
 */
export const messages: Record<Language, Record<string, string>> = {
  'zh-CN': {
    'common.ok': '操作成功',
    'common.internal_error': '服务器内部错误，请稍后重试',
    'common.validation_error': '请求参数校验失败',
    'common.payload_too_large': '请求体过大，请减小后重试',
    'common.unauthorized': '未登录或登录已过期',
    'common.forbidden': '没有访问权限',
    'common.not_found': '请求的资源不存在',
    'product.error.not_found': '商品不存在或已下架',
    'order.error.not_found': '订单不存在',
    'order.error.expired': '订单已过期，请重新下单',
    'order.error.status_invalid': '当前订单状态不允许该操作',
    'order.error.order_no_unavailable': '单号生成服务暂不可用，请稍后重试',
    'payment.error.init_failed': '支付发起失败，请稍后重试',
    'validation.invalid_type': '字段类型不正确',
    'validation.too_small': '字段值小于允许范围',
    'validation.too_big': '字段值超出允许范围',
    'validation.invalid_format': '字段格式不正确',
    'validation.not_multiple_of': '字段值不符合要求',
    'validation.unrecognized_keys': '包含不允许的字段',
    'validation.invalid_union': '字段值不匹配任何允许的选项',
    'validation.invalid_key': '字段名无效',
    'validation.invalid_element': '数组元素无效',
    'validation.custom': '字段校验失败',
  },
  'en-US': {
    'common.ok': 'Operation succeeded',
    'common.internal_error': 'Internal server error, please try again later',
    'common.validation_error': 'Request validation failed',
    'common.payload_too_large': 'Request body is too large; please reduce its size',
    'common.unauthorized': 'Unauthorized or session expired',
    'common.forbidden': 'You do not have permission to access this resource',
    'common.not_found': 'The requested resource was not found',
    'product.error.not_found': 'Product not found or no longer available',
    'order.error.not_found': 'Order not found',
    'order.error.expired': 'The order has expired; please place a new one',
    'order.error.status_invalid': 'The current order status does not allow this operation',
    'order.error.order_no_unavailable':
      'Order number service is temporarily unavailable; please try again later',
    'payment.error.init_failed': 'Failed to initiate payment; please try again later',
    'validation.invalid_type': 'Invalid type',
    'validation.too_small': 'Value is below the allowed range',
    'validation.too_big': 'Value exceeds the allowed range',
    'validation.invalid_format': 'Invalid format',
    'validation.not_multiple_of': 'Value does not meet the requirement',
    'validation.unrecognized_keys': 'Contains disallowed fields',
    'validation.invalid_union': 'Value does not match any allowed option',
    'validation.invalid_key': 'Invalid field name',
    'validation.invalid_element': 'Invalid array element',
    'validation.custom': 'Field validation failed',
  },
}
