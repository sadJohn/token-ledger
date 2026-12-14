import { Injectable } from '@nestjs/common'
import { db, paymentRecords } from '@repo/db'
import { uuidv7 } from 'uuidv7'

@Injectable()
export class PaymentsRepository {
  /**
   * out_trade_no 复用订单号且带唯一约束：重复发起支付时保留已有 INIT 流水，
   * 用 onConflictDoNothing 保证幂等且不覆盖后续回调写入的状态。
   */
  async ensureInitRecord(input: { orderNo: string; amountCents: number }): Promise<void> {
    await db
      .insert(paymentRecords)
      .values({
        id: uuidv7(),
        orderNo: input.orderNo,
        channel: 'ALIPAY_SANDBOX',
        outTradeNo: input.orderNo,
        amountCents: input.amountCents,
        status: 'INIT',
      })
      .onConflictDoNothing()
  }
}
