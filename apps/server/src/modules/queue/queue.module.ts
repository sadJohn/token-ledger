import { Module } from '@nestjs/common'
import { JobQueueService } from './job-queue.service.js'

/** 通用 BullMQ 基础设施：连接的建立与释放、生产者、消费者都在 JobQueueService 内部。 */
@Module({
  providers: [JobQueueService],
  exports: [JobQueueService],
})
export class QueueModule {}
