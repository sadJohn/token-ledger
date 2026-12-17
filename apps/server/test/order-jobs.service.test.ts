import { afterEach, describe, expect, it, vi } from 'vitest'
import {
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

function findCloseCall(add: ReturnType<typeof vi.fn>) {
  return add.mock.calls.find(([, , options]) => {
    const opts = options as { jobId: string }
    return opts.jobId === 'close-TL1'
  })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('OrderJobsService', () => {
  it('下单后投递 3 次查单 + 1 次按 expiredAt 推导延迟的关单', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-17T00:00:00Z'))
    const { service, queue, add } = fakeQueueService()
    await new OrderJobsService(service).enqueueOrderJobs('TL1', new Date('2026-12-17T00:15:00Z'))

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
      expect.objectContaining({ delay: 900_000, jobId: 'close-TL1' }),
    )
  })

  it('订单已过期时关单延迟钳制为 0，立即执行', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-17T00:20:00Z'))
    const { service, add } = fakeQueueService()
    await new OrderJobsService(service).enqueueOrderJobs('TL1', new Date('2026-12-17T00:15:00Z'))

    const closeCall = findCloseCall(add)
    expect(closeCall?.[2]).toEqual(expect.objectContaining({ delay: 0 }))
  })

  it('关单任务带重试，避免渠道抖动导致订单永久 PENDING', async () => {
    const { service, add } = fakeQueueService()
    await new OrderJobsService(service).enqueueOrderJobs('TL1', new Date(Date.now() + 900_000))

    expect(findCloseCall(add)?.[2]).toEqual(
      expect.objectContaining({
        attempts: 3,
        backoff: expect.objectContaining({ type: 'exponential' }),
      }),
    )
  })
})
