import { Injectable } from '@nestjs/common'
import type { ConsumePointsResult, WalletDto } from '@repo/shared'
import { WalletRepository } from './wallet.repository.js'

@Injectable()
export class WalletService {
  constructor(private readonly repository: WalletRepository) {}

  /** 未建户用户按 0 余额返回，前端无需区分“无钱包”与“余额为 0”。 */
  async getWallet(userId: string): Promise<WalletDto> {
    const row = await this.repository.findByUserId(userId)
    return {
      balance: row?.balance ?? 0,
      subscriptionExpiresAt: row?.subscriptionExpiresAt?.toISOString() ?? null,
    }
  }

  async consume(
    userId: string,
    points: number,
    idempotencyKey: string,
  ): Promise<ConsumePointsResult> {
    const { balance } = await this.repository.consume(userId, points, idempotencyKey)
    return { balance, chargedPoints: points }
  }
}
