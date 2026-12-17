/** 对账队列：每日定时对账独立队列，与订单生命周期等业务队列互不影响。 */
export const RECONCILIATION_QUEUE_NAME = 'reconciliation'
export const RECONCILIATION_JOB = { Daily: 'daily-reconcile' } as const
/** 每日 02:00（东八区）自动对账前一天账单 */
export const RECONCILIATION_CRON = { pattern: '0 2 * * *', tz: 'Asia/Shanghai' } as const
/** 调度器固定 id：重复启动或多实例部署时 upsert 同一调度，不会重复注册任务 */
export const RECONCILIATION_DAILY_JOB_ID = 'reconcile-daily'
