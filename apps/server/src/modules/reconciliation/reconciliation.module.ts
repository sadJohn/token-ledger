import { Module } from '@nestjs/common'
import { AdminGuard } from '../../common/guards/admin.guard.js'
import { ReconciliationController } from './reconciliation.controller.js'
import { ReconciliationRepository } from './reconciliation.repository.js'
import { ReconciliationService } from './reconciliation.service.js'

@Module({
  controllers: [ReconciliationController],
  providers: [ReconciliationRepository, ReconciliationService, AdminGuard],
  exports: [ReconciliationService],
})
export class ReconciliationModule {}
