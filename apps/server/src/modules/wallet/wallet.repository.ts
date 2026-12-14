import { HttpStatus, Injectable } from '@nestjs/common'
import { db, wallets, walletTransactions } from '@repo/db'
import { ErrorCode, MessageKey } from '@repo/shared'
import Big from 'big.js'
import { and, eq } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { BusinessException } from '../../common/exceptions/business.exception.js'

export type WalletEntity = typeof wallets.$inferSelect

export interface ConsumeOutcome {
  balance: number
  /** true 表示命中幂等回放：本次未扣费，balance 为首次扣减后的余额。 */
  replayed: boolean
}

@Injectable()
export class WalletRepository {
  async findByUserId(userId: string): Promise<WalletEntity | null> {
    const rows = await db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1)
    return rows[0] ?? null
  }

  /**
   * 原子扣减 + 幂等去重。
   * 先锁钱包行把同一用户的扣减串行化，余额校验、扣减与账本写入处于同一临界区；
   * 幂等键落在账本 refNo 上，重复提交（误连点、重试）直接复用首次结果，不会二次扣费。
   */
  async consume(userId: string, points: number, idempotencyKey: string): Promise<ConsumeOutcome> {
    return db.transaction(async (tx) => {
      // 首次消费时惰性建户，避免因缺钱包行而误判余额不足
      await tx.insert(wallets).values({ userId }).onConflictDoNothing()

      const [wallet] = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.userId, userId))
        .for('update')

      if (!wallet) {
        throw new Error('钱包建户后仍无法读取')
      }

      const [existing] = await tx
        .select()
        .from(walletTransactions)
        .where(
          and(
            eq(walletTransactions.userId, userId),
            eq(walletTransactions.type, 'CONSUME'),
            eq(walletTransactions.refNo, idempotencyKey),
          ),
        )
        .limit(1)

      if (existing) {
        return { balance: existing.balanceAfter, replayed: true }
      }

      if (wallet.balance < points) {
        throw new BusinessException(
          ErrorCode.InsufficientBalance,
          MessageKey.InsufficientBalance,
          { required: points },
          HttpStatus.CONFLICT,
        )
      }

      const balanceBefore = wallet.balance
      const balanceAfter = new Big(balanceBefore).minus(points).toNumber()

      await tx
        .update(wallets)
        .set({ balance: balanceAfter, version: wallet.version + 1 })
        .where(eq(wallets.userId, userId))

      await tx.insert(walletTransactions).values({
        id: uuidv7(),
        userId,
        type: 'CONSUME',
        amount: -points,
        balanceBefore,
        balanceAfter,
        refNo: idempotencyKey,
      })

      return { balance: balanceAfter, replayed: false }
    })
  }
}
