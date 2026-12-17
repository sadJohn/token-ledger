import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common'
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core'
import { AppController } from './app.controller.js'
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js'
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js'
import { AccessLogMiddleware } from './common/middleware/access-log.middleware.js'
import { formBodyMiddleware } from './common/middleware/form-body.middleware.js'
import { RequestIdMiddleware } from './common/middleware/request-id.middleware.js'
import { SecurityHeadersMiddleware } from './common/middleware/security-headers.middleware.js'
import { ConfigModule } from './config/config.module.js'
import { AuthModule } from './modules/auth/auth.module.js'
import { OrderNoModule } from './modules/order-no/order-no.module.js'
import { OrderJobsWorkerModule } from './modules/orders/jobs/order-jobs.worker.module.js'
import { OrdersModule } from './modules/orders/orders.module.js'
import { PaymentsModule } from './modules/payments/payments.module.js'
import { PlaygroundModule } from './modules/playground/playground.module.js'
import { ProductsModule } from './modules/products/products.module.js'
import { RealtimeModule } from './modules/realtime/realtime.module.js'
import { ReconciliationWorkerModule } from './modules/reconciliation/jobs/reconciliation-worker.module.js'
import { ReconciliationModule } from './modules/reconciliation/reconciliation.module.js'
import { RedisModule } from './modules/redis/redis.module.js'
import { RefundsModule } from './modules/refunds/refunds.module.js'
import { WalletModule } from './modules/wallet/wallet.module.js'

@Module({
  imports: [
    ConfigModule,
    RedisModule,
    AuthModule,
    OrderNoModule,
    ProductsModule,
    OrdersModule,
    PaymentsModule,
    OrderJobsWorkerModule,
    RealtimeModule,
    RefundsModule,
    ReconciliationModule,
    ReconciliationWorkerModule,
    WalletModule,
    PlaygroundModule,
  ],
  controllers: [AppController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(
        RequestIdMiddleware,
        SecurityHeadersMiddleware,
        AccessLogMiddleware,
        formBodyMiddleware,
      )
      // path-to-regexp v8 只接受具名通配符；{*path} 含零段匹配，等价于旧 '*' 的全路径覆盖
      .forRoutes('{*path}')
  }
}
