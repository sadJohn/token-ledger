import { Module } from '@nestjs/common'
import { OrderNoModule } from '../order-no/order-no.module.js'
import { PaymentsModule } from '../payments/payments.module.js'
import { RefundsRepository } from './refunds.repository.js'
import { RefundsService } from './refunds.service.js'

@Module({
  imports: [PaymentsModule, OrderNoModule],
  providers: [RefundsRepository, RefundsService],
  // Task 5 管理端 Controller 消费 RefundsService
  exports: [RefundsService],
})
export class RefundsModule {}
