import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common'
import {
  type AdminOrderListQuery,
  adminOrderListQuerySchema,
  type Paginated,
  type RefundableQuote,
  type RefundListQuery,
  type RefundRequest,
  type RefundResult,
  refundListQuerySchema,
  refundRequestSchema,
} from '@repo/shared'
import { AdminGuard } from '../../common/guards/admin.guard.js'
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js'
import type { AdminOrderListItem } from '../orders/orders.repository.js'
import { OrdersRepository } from '../orders/orders.repository.js'
import type { RefundListItem } from './refunds.repository.js'
import { RefundsService } from './refunds.service.js'

/** 管理端退款单：发起退款与分页查询，全部要求管理员身份。 */
@Controller('admin/refunds')
@UseGuards(AdminGuard)
export class AdminRefundsController {
  constructor(private readonly refundsService: RefundsService) {}

  @Post()
  async create(
    @Body(new ZodValidationPipe(refundRequestSchema)) input: RefundRequest,
  ): Promise<RefundResult> {
    return this.refundsService.refund(input)
  }

  @Get()
  async list(
    @Query(new ZodValidationPipe(refundListQuerySchema)) query: RefundListQuery,
  ): Promise<Paginated<RefundListItem>> {
    return this.refundsService.list(query)
  }
}

/** 管理端订单：退款入口的订单列表与可退额度预览。 */
@Controller('admin/orders')
@UseGuards(AdminGuard)
export class AdminOrdersController {
  constructor(
    private readonly ordersRepository: OrdersRepository,
    private readonly refundsService: RefundsService,
  ) {}

  @Get()
  async list(
    @Query(new ZodValidationPipe(adminOrderListQuerySchema)) query: AdminOrderListQuery,
  ): Promise<Paginated<AdminOrderListItem>> {
    return this.ordersRepository.listForAdmin(query)
  }

  @Get(':orderNo/refundable')
  async refundable(@Param('orderNo') orderNo: string): Promise<RefundableQuote> {
    return this.refundsService.quote(orderNo)
  }
}
