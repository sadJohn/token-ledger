import { Module } from '@nestjs/common'
import { SessionGuard } from '../../common/guards/session.guard.js'
import { ConfigService } from '../../config/config.service.js'
import { OrdersModule } from '../orders/orders.module.js'
import { RealtimeModule } from '../realtime/realtime.module.js'
import { ALIPAY_OPTIONS, type AlipayOptions, AlipayService } from './alipay.service.js'
import { PaymentNotifyController } from './payment-notify.controller.js'
import { PaymentNotifyService } from './payment-notify.service.js'
import { PaymentsController } from './payments.controller.js'
import { PaymentsRepository } from './payments.repository.js'
import { PaymentsService } from './payments.service.js'

@Module({
  imports: [OrdersModule, RealtimeModule],
  controllers: [PaymentsController, PaymentNotifyController],
  providers: [
    PaymentsRepository,
    PaymentsService,
    PaymentNotifyService,
    AlipayService,
    SessionGuard,
    {
      // 支付宝参数在启动阶段已由 zod 校验，这里只做装配，业务层不散读 process.env
      provide: ALIPAY_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService): AlipayOptions => ({
        appId: config.get('ALIPAY_APP_ID'),
        gateway: config.get('ALIPAY_GATEWAY'),
        privateKey: config.get('ALIPAY_PRIVATE_KEY'),
        publicKey: config.get('ALIPAY_PUBLIC_KEY'),
        notifyUrl: config.get('ALIPAY_NOTIFY_URL'),
        returnUrl: config.get('ALIPAY_RETURN_URL'),
      }),
    },
  ],
  // JobsModule 的订单任务处理器需要调用主动查单与超时关单；RefundsModule 复用 AlipayService 发起渠道退款
  exports: [PaymentsService, AlipayService],
})
export class PaymentsModule {}
