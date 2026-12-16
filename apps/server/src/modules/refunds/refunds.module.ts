import { Module } from '@nestjs/common'
import { AdminGuard } from '../../common/guards/admin.guard.js'
import { OrderNoModule } from '../order-no/order-no.module.js'
import { OrdersModule } from '../orders/orders.module.js'
import { PaymentsModule } from '../payments/payments.module.js'
import { AdminOrdersController, AdminRefundsController } from './refunds.controller.js'
import { RefundsRepository } from './refunds.repository.js'
import { RefundsService } from './refunds.service.js'

@Module({
  imports: [PaymentsModule, OrdersModule, OrderNoModule],
  controllers: [AdminRefundsController, AdminOrdersController],
  providers: [RefundsRepository, RefundsService, AdminGuard],
  exports: [RefundsService],
})
export class RefundsModule {}
