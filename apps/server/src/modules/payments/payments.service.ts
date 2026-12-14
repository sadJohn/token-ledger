import { HttpStatus, Injectable } from '@nestjs/common'
import { ErrorCode, MessageKey, type PagePayResult } from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { OrdersService } from '../orders/orders.service.js'
import { AlipayService } from './alipay.service.js'
import { PaymentsRepository } from './payments.repository.js'

@Injectable()
export class PaymentsService {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly paymentsRepository: PaymentsRepository,
    private readonly alipayService: AlipayService,
  ) {}

  /**
   * 发起电脑网站支付：顺序为「校验收货 → 校验状态与过期 → 落 INIT 流水 → 签名生成跳转链接」。
   * 订单归属与存在性由 getOwnedOrder 统一保证，他人订单一律 ORDER_NOT_FOUND。
   */
  async createPagePay(userId: string, orderNo: string): Promise<PagePayResult> {
    const { order, productNameKey } = await this.ordersService.getOwnedOrder(userId, orderNo)

    if (order.status !== 'PENDING') {
      throw new BusinessException(
        ErrorCode.OrderStatusInvalid,
        MessageKey.OrderStatusInvalid,
        undefined,
        HttpStatus.CONFLICT,
      )
    }

    if (order.expiredAt.getTime() <= Date.now()) {
      throw new BusinessException(
        ErrorCode.OrderExpired,
        MessageKey.OrderExpired,
        undefined,
        HttpStatus.CONFLICT,
      )
    }

    await this.paymentsRepository.ensureInitRecord({
      orderNo: order.orderNo,
      amountCents: order.amountCents,
    })

    try {
      const payUrl = this.alipayService.createPagePayUrl({
        orderNo: order.orderNo,
        amountCents: order.amountCents,
        subject: productNameKey,
      })

      return { payUrl }
    } catch {
      // 签名或 SDK 配置异常不向前端泄露细节，统一包装为支付发起失败
      throw new BusinessException(
        ErrorCode.PaymentInitFailed,
        MessageKey.PaymentInitFailed,
        { orderNo },
        HttpStatus.BAD_GATEWAY,
      )
    }
  }
}
