import { Injectable, Module, type OnModuleInit } from '@nestjs/common'
import { AdminGuard } from '../../common/guards/admin.guard.js'
import { JobQueueService } from '../queue/job-queue.service.js'
import { QueueModule } from '../queue/queue.module.js'
import {
  RECONCILIATION_CRON,
  RECONCILIATION_DAILY_JOB_ID,
  RECONCILIATION_JOB,
  RECONCILIATION_QUEUE_NAME,
} from './jobs/reconciliation-job.constants.js'
import { ReconciliationController } from './reconciliation.controller.js'
import { ReconciliationRepository } from './reconciliation.repository.js'
import { ReconciliationService } from './reconciliation.service.js'

/** 每日对账调度注册：启动时 upsert 固定调度 id，重启或多实例不会重复注册。 */
@Injectable()
export class ReconciliationScheduler implements OnModuleInit {
  constructor(private readonly jobQueueService: JobQueueService) {}

  onModuleInit(): Promise<void> {
    return this.enqueueDailyJob()
  }

  async enqueueDailyJob(): Promise<void> {
    await this.jobQueueService
      .queue(RECONCILIATION_QUEUE_NAME)
      .upsertJobScheduler(
        RECONCILIATION_DAILY_JOB_ID,
        RECONCILIATION_CRON,
        RECONCILIATION_JOB.Daily,
        {},
      )
  }
}

@Module({
  imports: [QueueModule],
  controllers: [ReconciliationController],
  providers: [ReconciliationRepository, ReconciliationService, ReconciliationScheduler, AdminGuard],
  exports: [ReconciliationService],
})
export class ReconciliationModule {}
