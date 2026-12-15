import { Injectable } from '@nestjs/common'
import { PaymentsService } from '../../payments/payments.service.js'
import { ORDER_JOB } from './order-job.constants.js'

@Injectable()
export class OrderJobsHandler {
  constructor(private readonly paymentsService: PaymentsService) {}

  /** 按任务名分派：查单与关单都必须幂等，重复执行只会读到已流转的订单状态。 */
  async handle(job: { name: string; data: { orderNo: string } }): Promise<void> {
    switch (job.name) {
      case ORDER_JOB.Query:
        await this.paymentsService.syncOrderWithChannel(job.data.orderNo)
        return
      case ORDER_JOB.Close:
        await this.paymentsService.closeExpiredOrder(job.data.orderNo)
        return
      default:
        // 未知任务名直接抛错，让 BullMQ 把任务标为失败，避免配置错误被静默吞掉
        throw new Error(`unknown order job: ${job.name}`)
    }
  }
}
