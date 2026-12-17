import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common'
import type { CreateOrderInput, OrderDto } from '@repo/shared'
import { createOrderSchema } from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorator.js'
import { SessionGuard } from '../../common/guards/session.guard.js'
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js'
import type { SessionUser } from '../auth/auth.service.js'
import { OrdersService } from './orders.service.js'

/** 订单中心：全部接口要求登录，用户只能操作自己的订单。 */
@Controller('orders')
@UseGuards(SessionGuard)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  async create(
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(createOrderSchema)) input: CreateOrderInput,
  ): Promise<OrderDto> {
    return this.ordersService.create(user.id, input)
  }

  @Get('by-out-trade-no/:outTradeNo')
  async getByOutTradeNo(
    @CurrentUser() user: SessionUser,
    @Param('outTradeNo') outTradeNo: string,
  ): Promise<OrderDto> {
    return this.ordersService.getOwnedOrderDtoByOutTradeNo(user.id, outTradeNo)
  }

  @Get(':orderNo')
  async get(
    @CurrentUser() user: SessionUser,
    @Param('orderNo') orderNo: string,
  ): Promise<OrderDto> {
    return this.ordersService.getOwnedOrderDto(user.id, orderNo)
  }
}
