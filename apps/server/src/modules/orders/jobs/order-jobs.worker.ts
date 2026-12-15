import { Injectable, type OnModuleInit } from '@nestjs/common'
import { JobQueueService } from '../../queue/job-queue.service.js'
import { ORDER_QUEUE_NAME, type OrderJobData } from './order-job.constants.js'
import { OrderJobsHandler } from './order-jobs.handler.js'

@Injectable()
export class OrderJobsWorker implements OnModuleInit {
  constructor(
    private readonly jobQueue: JobQueueService,
    private readonly handler: OrderJobsHandler,
  ) {}

  onModuleInit(): void {
    this.jobQueue.start<OrderJobData>(ORDER_QUEUE_NAME, (job) => this.handler.handle(job))
  }
}
