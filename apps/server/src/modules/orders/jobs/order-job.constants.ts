/** 订单生命周期队列：与用户 / 通知等其它业务队列互不影响。 */
export const ORDER_QUEUE_NAME = 'order-lifecycle'
export const ORDER_JOB = { Query: 'query-order', Close: 'close-order' } as const
/** 下单后 +1m / +3m / +10m 主动查单，覆盖 Webhook 漏接 */
export const QUERY_DELAYS_MS = [60_000, 180_000, 600_000] as const
/** +15m 超时关单，与 orders.expired_at 默认值一致 */
export const CLOSE_DELAY_MS = 900_000

/** 订单任务载荷：只带订单号，处理器回库取权威状态，避免任务里携带过期快照。 */
export interface OrderJobData {
  orderNo: string
}
