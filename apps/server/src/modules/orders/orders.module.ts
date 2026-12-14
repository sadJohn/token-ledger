import { Module } from '@nestjs/common'
import { SessionGuard } from '../../common/guards/session.guard.js'
import { OrderNoModule } from '../order-no/order-no.module.js'
import { ProductsModule } from '../products/products.module.js'
import { OrdersController } from './orders.controller.js'
import { OrdersRepository } from './orders.repository.js'
import { OrdersService } from './orders.service.js'

@Module({
  imports: [ProductsModule, OrderNoModule],
  controllers: [OrdersController],
  // SessionGuard 依赖全局 AuthModule 提供的 AuthService
  providers: [OrdersRepository, OrdersService, SessionGuard],
  exports: [OrdersService],
})
export class OrdersModule {}
