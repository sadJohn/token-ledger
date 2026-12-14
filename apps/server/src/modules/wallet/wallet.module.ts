import { Module } from '@nestjs/common'
import { SessionGuard } from '../../common/guards/session.guard.js'
import { WalletController } from './wallet.controller.js'
import { WalletRepository } from './wallet.repository.js'
import { WalletService } from './wallet.service.js'

@Module({
  controllers: [WalletController],
  // SessionGuard 依赖全局 AuthModule 提供的 AuthService
  providers: [WalletRepository, WalletService, SessionGuard],
  exports: [WalletService],
})
export class WalletModule {}
