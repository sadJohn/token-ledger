import { Controller, Get, UseGuards } from '@nestjs/common'
import type { WalletDto } from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorator.js'
import { SessionGuard } from '../../common/guards/session.guard.js'
import type { SessionUser } from '../auth/auth.service.js'
import { WalletService } from './wallet.service.js'

/** 钱包查询接口：仅能查看自己的余额与订阅到期时间。 */
@Controller('wallet')
@UseGuards(SessionGuard)
export class WalletController {
  constructor(private readonly walletService: WalletService) {}

  @Get()
  async getWallet(@CurrentUser() user: SessionUser): Promise<WalletDto> {
    return this.walletService.getWallet(user.id)
  }
}
