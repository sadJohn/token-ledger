import { Body, Controller, Post, UseGuards } from '@nestjs/common'
import {
  type PlaygroundRequest,
  type PlaygroundResult,
  playgroundRequestSchema,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorator.js'
import { SessionGuard } from '../../common/guards/session.guard.js'
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js'
import type { SessionUser } from '../auth/auth.service.js'
import { WalletService } from '../wallet/wallet.service.js'

/** Prompt Playground：先扣算力再返回模拟结果，扣减与查询共用钱包账本。 */
@Controller('playground')
@UseGuards(SessionGuard)
export class PlaygroundController {
  constructor(private readonly walletService: WalletService) {}

  @Post('completions')
  async complete(
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(playgroundRequestSchema)) input: PlaygroundRequest,
  ): Promise<PlaygroundResult> {
    const { balance, chargedPoints } = await this.walletService.consume(
      user.id,
      input.points,
      input.idempotencyKey,
    )
    // 只返回 i18n Key，由前端按当前语言渲染，后端不硬编码文案
    return { replyKey: 'playground.mock_reply', balance, chargedPoints }
  }
}
