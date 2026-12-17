import { Body, Controller, Headers, Post, UseGuards } from '@nestjs/common'
import { type PagePayRequest, type PagePayResult, pagePayRequestSchema } from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorator.js'
import { SessionGuard } from '../../common/guards/session.guard.js'
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js'
import type { SessionUser } from '../auth/auth.service.js'
import { PaymentsService } from './payments.service.js'

/** 支付发起接口：要求登录，只能为自己的订单发起支付。 */
@Controller('payments')
@UseGuards(SessionGuard)
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('alipay/page-pay')
  async createPagePay(
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(pagePayRequestSchema)) input: PagePayRequest,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<PagePayResult> {
    return this.paymentsService.createPagePay(user.id, input.orderNo, acceptLanguage)
  }
}
