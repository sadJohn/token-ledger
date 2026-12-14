import { Module } from '@nestjs/common'
import { SessionGuard } from '../../common/guards/session.guard.js'
import { WalletModule } from '../wallet/wallet.module.js'
import { PlaygroundController } from './playground.controller.js'

@Module({
  imports: [WalletModule],
  controllers: [PlaygroundController],
  providers: [SessionGuard],
})
export class PlaygroundModule {}
