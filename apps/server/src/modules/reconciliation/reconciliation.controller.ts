import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common'
import {
  type Paginated,
  type ReconciliationDiscrepancyItem,
  type ReconciliationQuery,
  type ReconciliationRunRequest,
  type ReconciliationRunResult,
  reconciliationQuerySchema,
  reconciliationRunRequestSchema,
} from '@repo/shared'
import { AdminGuard } from '../../common/guards/admin.guard.js'
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js'
import { ReconciliationService } from './reconciliation.service.js'

/** 管理端对账：触发一次对账与分页查询差异明细，全部要求管理员身份。 */
@Controller('admin/reconciliation')
@UseGuards(AdminGuard)
export class ReconciliationController {
  constructor(private readonly reconciliationService: ReconciliationService) {}

  @Post('run')
  async run(
    @Body(new ZodValidationPipe(reconciliationRunRequestSchema)) input: ReconciliationRunRequest,
  ): Promise<ReconciliationRunResult> {
    return this.reconciliationService.run(input)
  }

  @Get('discrepancies')
  async listDiscrepancies(
    @Query(new ZodValidationPipe(reconciliationQuerySchema)) query: ReconciliationQuery,
  ): Promise<Paginated<ReconciliationDiscrepancyItem>> {
    return this.reconciliationService.listDiscrepancies(query)
  }
}
