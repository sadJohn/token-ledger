import { describe, expect, it, vi } from 'vitest'
import { ORDER_JOB } from '../src/modules/orders/jobs/order-job.constants.js'
import { OrderJobsHandler } from '../src/modules/orders/jobs/order-jobs.handler.js'
import type { PaymentsService } from '../src/modules/payments/payments.service.js'

function fakePayments() {
  const syncOrderWithChannel = vi.fn(async () => 'ignored' as const)
  const closeExpiredOrder = vi.fn(async () => undefined)
  return {
    payments: { syncOrderWithChannel, closeExpiredOrder } as unknown as PaymentsService,
    syncOrderWithChannel,
    closeExpiredOrder,
  }
}

describe('OrderJobsHandler', () => {
  it('query-order 调主动查单', async () => {
    const { payments, syncOrderWithChannel } = fakePayments()
    await new OrderJobsHandler(payments).handle({ name: ORDER_JOB.Query, data: { orderNo: 'TL1' } })
    expect(syncOrderWithChannel).toHaveBeenCalledWith('TL1')
  })

  it('close-order 调超时关单', async () => {
    const { payments, closeExpiredOrder } = fakePayments()
    await new OrderJobsHandler(payments).handle({ name: ORDER_JOB.Close, data: { orderNo: 'TL1' } })
    expect(closeExpiredOrder).toHaveBeenCalledWith('TL1')
  })

  it('未知任务名抛错，交由 BullMQ 标记失败', async () => {
    const { payments } = fakePayments()
    await expect(
      new OrderJobsHandler(payments).handle({ name: 'unknown', data: { orderNo: 'TL1' } }),
    ).rejects.toThrow('unknown')
  })
})
