import { Injectable } from '@nestjs/common'
import { JobQueue, JobQueueService } from '../../queue/job-queue.service.js'
import { ORDER_JOB, ORDER_QUEUE_NAME, QUERY_DELAYS_MS } from './order-job.constants.js'

@Injectable()
export class OrderJobsService {
  private readonly queue: JobQueue

  constructor(jobQueue: JobQueueService) {
    this.queue = jobQueue.queue(ORDER_QUEUE_NAME)
  }

  /**
   * 下单成功后投递 4 个延时任务：3 次主动查单 + 1 次超时关单。
   * 关单延迟由订单权威过期时间 expiredAt 推导，不复制常量，避免 TTL 调整后两处不一致导致提前关单。
   * jobId 由订单号派生，重复投递同一订单时 BullMQ 不会产生重复任务；
   * 分隔符用 `-`，BullMQ 会拒绝含 `:` 且分段不为 3 的自定义 jobId。
   */
  async enqueueOrderJobs(orderNo: string, expiredAt: Date): Promise<void> {
    const closeDelay = Math.max(expiredAt.getTime() - Date.now(), 0)

    await Promise.all([
      ...QUERY_DELAYS_MS.map((delay) =>
        this.queue.add(
          ORDER_JOB.Query,
          { orderNo },
          {
            delay,
            jobId: `query-${orderNo}-${delay}`,
            attempts: 3,
            backoff: { type: 'exponential', delay: 5_000 },
          },
        ),
      ),
      // 关单要调两到三次支付宝接口，渠道抖动（沙箱实测出现过 504）只跑一次会让订单永久停在 PENDING；
      // closeExpiredOrder 自身幂等，重试安全。
      this.queue.add(
        ORDER_JOB.Close,
        { orderNo },
        {
          delay: closeDelay,
          jobId: `close-${orderNo}`,
          attempts: 3,
          backoff: { type: 'exponential', delay: 10_000 },
        },
      ),
    ])
  }
}
