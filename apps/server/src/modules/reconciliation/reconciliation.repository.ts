import { Injectable } from '@nestjs/common'
import { db, paymentRecords, reconciliationDiscrepancies, reconciliationRuns } from '@repo/db'
import {
  type Paginated,
  paginate,
  type ReconciliationDiscrepancyItem,
  type ReconciliationDiscrepancyType,
  type ReconciliationQuery,
  toOffsetPagination,
} from '@repo/shared'
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'

/** 本地成功支付快照：同时携带订单号与商户交易号，与渠道账单按 outTradeNo 比对。 */
export interface LocalPaymentSnapshot {
  orderNo: string
  outTradeNo: string
  amountCents: number
  tradeNo: string | null
  status: string
}

/** 单条对账差异（落库前形态）。 */
export interface ReconciliationDiscrepancy {
  type: ReconciliationDiscrepancyType
  orderNo: string
  localAmountCents: number | null
  channelAmountCents: number | null
  tradeNo: string | null
}

export interface StartRunInput {
  id: string
  billDate: string
}

export interface CompleteRunInput {
  id: string
  billEntryCount: number
  localRecordCount: number
  discrepancies: ReconciliationDiscrepancy[]
}

@Injectable()
export class ReconciliationRepository {
  /**
   * 开启新批次。同一账单日期重复对账时先清理旧批次及其差异，
   * 既避免 bill_date 唯一约束冲突，也防止旧差异残留在新报表里。
   */
  async startRun(input: StartRunInput): Promise<void> {
    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: reconciliationRuns.id })
        .from(reconciliationRuns)
        .where(eq(reconciliationRuns.billDate, input.billDate))
        .limit(1)

      if (existing) {
        await tx
          .delete(reconciliationDiscrepancies)
          .where(eq(reconciliationDiscrepancies.runId, existing.id))
        await tx.delete(reconciliationRuns).where(eq(reconciliationRuns.id, existing.id))
      }

      await tx.insert(reconciliationRuns).values({
        id: input.id,
        billDate: input.billDate,
        status: 'RUNNING',
      })
    })
  }

  /** 批次成功：同一事务内写入差异明细并回填统计计数，避免报表读到半成品。 */
  async completeRun(input: CompleteRunInput): Promise<void> {
    await db.transaction(async (tx) => {
      if (input.discrepancies.length > 0) {
        await tx.insert(reconciliationDiscrepancies).values(
          input.discrepancies.map((discrepancy) => ({
            id: uuidv7(),
            runId: input.id,
            type: discrepancy.type,
            orderNo: discrepancy.orderNo,
            localAmountCents: discrepancy.localAmountCents,
            channelAmountCents: discrepancy.channelAmountCents,
            tradeNo: discrepancy.tradeNo,
          })),
        )
      }

      await tx
        .update(reconciliationRuns)
        .set({
          status: 'SUCCEEDED',
          billEntryCount: input.billEntryCount,
          localRecordCount: input.localRecordCount,
          discrepancyCount: input.discrepancies.length,
          updatedAt: new Date(),
        })
        .where(eq(reconciliationRuns.id, input.id))
    })
  }

  async failRun(id: string): Promise<void> {
    await db
      .update(reconciliationRuns)
      .set({ status: 'FAILED', updatedAt: new Date() })
      .where(eq(reconciliationRuns.id, id))
  }

  /** 按成功时间区间查本地成功支付流水（区间左闭右开）。 */
  async findSuccessfulPayments(from: Date, to: Date): Promise<LocalPaymentSnapshot[]> {
    const rows = await db
      .select({
        orderNo: paymentRecords.orderNo,
        outTradeNo: paymentRecords.outTradeNo,
        amountCents: paymentRecords.amountCents,
        tradeNo: paymentRecords.tradeNo,
        status: paymentRecords.status,
      })
      .from(paymentRecords)
      .where(
        and(
          eq(paymentRecords.status, 'SUCCESS'),
          gte(paymentRecords.updatedAt, from),
          lt(paymentRecords.updatedAt, to),
        ),
      )

    return rows.map((row) => ({
      orderNo: row.orderNo,
      outTradeNo: row.outTradeNo,
      amountCents: row.amountCents,
      tradeNo: row.tradeNo,
      status: row.status,
    }))
  }

  /** 差异明细分页查询：按账单日期与差异类型过滤，创建时间倒序。 */
  async listDiscrepancies(
    query: ReconciliationQuery,
  ): Promise<Paginated<ReconciliationDiscrepancyItem>> {
    const { limit, offset } = toOffsetPagination(query)
    const conditions = []
    if (query.billDate) {
      conditions.push(eq(reconciliationRuns.billDate, query.billDate))
    }
    if (query.type) {
      conditions.push(eq(reconciliationDiscrepancies.type, query.type))
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined

    const [countRow] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(reconciliationDiscrepancies)
      .innerJoin(reconciliationRuns, eq(reconciliationDiscrepancies.runId, reconciliationRuns.id))
      .where(where)
    const total = Number(countRow?.total ?? 0)

    const rows = await db
      .select({
        id: reconciliationDiscrepancies.id,
        type: reconciliationDiscrepancies.type,
        orderNo: reconciliationDiscrepancies.orderNo,
        localAmountCents: reconciliationDiscrepancies.localAmountCents,
        channelAmountCents: reconciliationDiscrepancies.channelAmountCents,
        tradeNo: reconciliationDiscrepancies.tradeNo,
      })
      .from(reconciliationDiscrepancies)
      .innerJoin(reconciliationRuns, eq(reconciliationDiscrepancies.runId, reconciliationRuns.id))
      .where(where)
      .orderBy(desc(reconciliationDiscrepancies.createdAt))
      .limit(limit)
      .offset(offset)

    return paginate(
      rows.map((row) => ({
        id: row.id,
        type: row.type as ReconciliationDiscrepancyType,
        orderNo: row.orderNo,
        localAmountCents: row.localAmountCents,
        channelAmountCents: row.channelAmountCents,
        tradeNo: row.tradeNo,
      })),
      total,
      query,
    )
  }
}
