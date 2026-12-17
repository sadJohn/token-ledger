import { Injectable, type OnModuleInit } from '@nestjs/common'
import dayjs from 'dayjs'
import timezone from 'dayjs/plugin/timezone.js'
import utc from 'dayjs/plugin/utc.js'
import { type JobPayload, JobQueueService } from '../../queue/job-queue.service.js'
import { ReconciliationService } from '../reconciliation.service.js'
import { RECONCILIATION_JOB, RECONCILIATION_QUEUE_NAME } from './reconciliation-job.constants.js'

dayjs.extend(utc)
dayjs.extend(timezone)

const SHANGHAI_TIMEZONE = 'Asia/Shanghai'

/** 东八区「昨天」的账单日期（YYYY-MM-DD），支付宝账单按东八区自然日切分。 */
export function billDateOfYesterday(now: Date = new Date()): string {
  return dayjs(now).tz(SHANGHAI_TIMEZONE).subtract(1, 'day').format('YYYY-MM-DD')
}

@Injectable()
export class ReconciliationWorker implements OnModuleInit {
  constructor(
    private readonly jobQueue: JobQueueService,
    private readonly reconciliationService: ReconciliationService,
  ) {}

  onModuleInit(): void {
    this.jobQueue.start(RECONCILIATION_QUEUE_NAME, (job) => this.handle(job))
  }

  async handle(job: JobPayload<unknown>): Promise<void> {
    if (job.name !== RECONCILIATION_JOB.Daily) {
      return
    }
    await this.reconciliationService.run({
      billDate: billDateOfYesterday(),
      source: 'MOCK',
    })
  }
}
