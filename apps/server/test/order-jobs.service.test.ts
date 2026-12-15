import { describe, expect, it, vi } from 'vitest'
import {
  CLOSE_DELAY_MS,
  ORDER_JOB,
  ORDER_QUEUE_NAME,
  QUERY_DELAYS_MS,
} from '../src/modules/orders/jobs/order-job.constants.js'
import { OrderJobsService } from '../src/modules/orders/jobs/order-jobs.service.js'
import type { JobQueue, JobQueueService } from '../src/modules/queue/job-queue.service.js'

function fakeQueueService() {
  const add = vi.fn(async () => undefined)
  const queue = vi.fn(() => ({ add }) as unknown as JobQueue)
  return { service: { queue } as unknown as JobQueueService, queue, add }
}

describe('OrderJobsService', () => {
  it('下单后投递 3 次查单 + 1 次关单', async () => {
    const { service, queue, add } = fakeQueueService()
    await new OrderJobsService(service).enqueueOrderJobs('TL1')

    expect(queue).toHaveBeenCalledWith(ORDER_QUEUE_NAME)
    expect(add).toHaveBeenCalledTimes(QUERY_DELAYS_MS.length + 1)
    for (const delay of QUERY_DELAYS_MS) {
      expect(add).toHaveBeenCalledWith(
        ORDER_JOB.Query,
        { orderNo: 'TL1' },
        expect.objectContaining({ delay, jobId: `query-TL1-${delay}` }),
      )
    }
    expect(add).toHaveBeenCalledWith(
      ORDER_JOB.Close,
      { orderNo: 'TL1' },
      expect.objectContaining({ delay: CLOSE_DELAY_MS, jobId: 'close-TL1' }),
    )
  })

  it('关单任务带重试，避免渠道抖动导致订单永久 PENDING', async () => {
    const { service, add } = fakeQueueService()
    await new OrderJobsService(service).enqueueOrderJobs('TL1')

    const closeCall = add.mock.calls.find(([, , options]) => {
      const opts = options as { jobId: string }
      return opts.jobId === 'close-TL1'
    })
    expect(closeCall?.[2]).toEqual(
      expect.objectContaining({
        attempts: 3,
        backoff: expect.objectContaining({ type: 'exponential' }),
      }),
    )
  })
})
