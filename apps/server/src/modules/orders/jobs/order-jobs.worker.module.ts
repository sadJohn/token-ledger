import { Module } from '@nestjs/common'
import { PaymentsModule } from '../../payments/payments.module.js'
import { QueueModule } from '../../queue/queue.module.js'
import { OrderJobsHandler } from './order-jobs.handler.js'
import { OrderJobsWorker } from './order-jobs.worker.js'

/**
 * 订单任务消费端：依赖 PaymentsModule 执行查单与关单，
 * 因此独立于 OrdersModule 注册在 AppModule，避免 OrdersModule → PaymentsModule 成环。
 */
@Module({
  imports: [PaymentsModule, QueueModule],
  providers: [OrderJobsHandler, OrderJobsWorker],
})
export class OrderJobsWorkerModule {}
