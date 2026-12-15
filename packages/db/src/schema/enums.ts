import { pgEnum } from 'drizzle-orm/pg-core'

// 商品类型：POINT_PACK 算力点卡，SUBSCRIPTION 订阅会员
export const productTypeEnum = pgEnum('product_type', ['POINT_PACK', 'SUBSCRIPTION'])

// 订单状态：待支付 / 支付中 / 已支付 / 已关闭 / 已全额退款 / 部分退款
export const orderStatusEnum = pgEnum('order_status', [
  'PENDING',
  'PAYING',
  'PAID',
  'CLOSED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
])

// 支付渠道：目前仅接入支付宝沙箱
export const paymentChannelEnum = pgEnum('payment_channel', ['ALIPAY_SANDBOX'])

// 渠道流水状态：初始化 / 成功 / 失败 / 已关闭
export const paymentStatusEnum = pgEnum('payment_status', ['INIT', 'SUCCESS', 'FAILED', 'CLOSED'])

// 退款状态：处理中 / 退款成功 / 退款失败
export const refundStatusEnum = pgEnum('refund_status', ['PROCESSING', 'SUCCESS', 'FAILED'])

// 用户角色：USER 普通用户，ADMIN 管理员（管理后台退款与对账）
export const userRoleEnum = pgEnum('user_role', ['USER', 'ADMIN'])

// 对账批次状态：执行中 / 对账成功 / 对账失败
export const reconciliationStatusEnum = pgEnum('reconciliation_status', [
  'RUNNING',
  'SUCCEEDED',
  'FAILED',
])

// 钱包变动类型：充值入账 / 算力消耗 / 退款扣回 / 人工调账
export const walletTransactionTypeEnum = pgEnum('wallet_transaction_type', [
  'RECHARGE',
  'CONSUME',
  'REFUND_DEDUCT',
  'ADMIN_ADJUST',
])
