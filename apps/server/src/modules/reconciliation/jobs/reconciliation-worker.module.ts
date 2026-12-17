import { Module } from '@nestjs/common'
import { QueueModule } from '../../queue/queue.module.js'
import { ReconciliationModule } from '../reconciliation.module.js'
import { ReconciliationWorker } from './reconciliation.worker.js'

/** 对账任务消费端：独立于 ReconciliationModule 注册在 AppModule，避免模块内消费与生产互相耦合。 */
@Module({
  imports: [QueueModule, ReconciliationModule],
  providers: [ReconciliationWorker],
})
export class ReconciliationWorkerModule {}
