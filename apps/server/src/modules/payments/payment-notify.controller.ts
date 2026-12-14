import { Controller, Logger, Post, Req, Res } from '@nestjs/common'
import type { NodeResponse } from '@nestjs/platform-node'
import type { FormBodyRequest } from '../../common/middleware/form-body.middleware.js'
import { PaymentNotifyService } from './payment-notify.service.js'

@Controller('payments/alipay')
export class PaymentNotifyController {
  private readonly logger = new Logger(PaymentNotifyController.name)

  constructor(private readonly notifyService: PaymentNotifyService) {}

  /**
   * 支付宝要求回调返回纯文本 success/failure。
   * 用 @Res() 直接写响应，绕过全局响应拦截器的 JSON 信封。
   */
  @Post('notify')
  async notify(@Req() req: FormBodyRequest, @Res() res: NodeResponse): Promise<void> {
    let ack = false
    try {
      ack = await this.notifyService.handle(req.rawBody ?? '', req.body ?? {})
    } catch (error) {
      // 兜底：内部异常也必须以纯文本响应，避免支付宝收到 JSON 信封后行为不可控
      this.logger.error(
        `支付回调处理异常: ${error instanceof Error ? error.message : String(error)}`,
      )
    }

    res.statusCode = 200
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.end(ack ? 'success' : 'failure')
  }
}
