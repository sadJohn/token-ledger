import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JobQueue, JobQueueService } from '../src/modules/queue/job-queue.service.js'
import { ReconciliationWorker } from '../src/modules/reconciliation/jobs/reconciliation.worker.js'
import {
  RECONCILIATION_JOB,
  RECONCILIATION_QUEUE_NAME,
} from '../src/modules/reconciliation/jobs/reconciliation-job.constants.js'
import { ReconciliationScheduler } from '../src/modules/reconciliation/reconciliation.module.js'
import type { ReconciliationService } from '../src/modules/reconciliation/reconciliation.service.js'

function fakeService() {
  const run = vi.fn(async () => ({
    runId: 'run-1',
    billDate: '2026-12-16',
    billEntryCount: 0,
    localRecordCount: 0,
    discrepancyCount: 0,
    byType: { LOCAL_MISSING: 0, CHANNEL_MISSING: 0, AMOUNT_MISMATCH: 0 },
  }))
  return { service: { run } as unknown as ReconciliationService, run }
}

function fakeQueueService() {
  const start = vi.fn()
  const upsertJobScheduler = vi.fn(async () => undefined)
  const queue = vi.fn(() => ({ upsertJobScheduler }) as unknown as JobQueue)
  return {
    service: { start, queue } as unknown as JobQueueService,
    start,
    queue,
    upsertJobScheduler,
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('ReconciliationWorker', () => {
  it('收到 daily-reconcile 时按东八区昨天与 MOCK 来源调用对账', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-17T10:00:00.000Z'))
    const { service, run } = fakeService()
    const { service: jobQueue } = fakeQueueService()
    const worker = new ReconciliationWorker(jobQueue, service)

    await worker.handle({ name: RECONCILIATION_JOB.Daily, data: {} })

    expect(run).toHaveBeenCalledWith({ billDate: '2026-12-16', source: 'MOCK' })
  })

  it('按 Asia/Shanghai 切日：UTC 17:30 已跨到东八区次日，昨天取东八区当天', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-17T17:30:00.000Z'))
    const { service, run } = fakeService()
    const { service: jobQueue } = fakeQueueService()
    const worker = new ReconciliationWorker(jobQueue, service)

    await worker.handle({ name: RECONCILIATION_JOB.Daily, data: {} })

    expect(run).toHaveBeenCalledWith({ billDate: '2026-12-17', source: 'MOCK' })
  })

  it('其他任务名直接忽略且不调用对账', async () => {
    const { service, run } = fakeService()
    const { service: jobQueue } = fakeQueueService()
    const worker = new ReconciliationWorker(jobQueue, service)

    await worker.handle({ name: 'some-other-job', data: {} })

    expect(run).not.toHaveBeenCalled()
  })

  it('对账抛错时错误向上冒泡，交由 BullMQ 记录失败', async () => {
    const { service, run } = fakeService()
    const boom = new Error('对账失败')
    run.mockRejectedValueOnce(boom)
    const { service: jobQueue } = fakeQueueService()
    const worker = new ReconciliationWorker(jobQueue, service)

    await expect(worker.handle({ name: RECONCILIATION_JOB.Daily, data: {} })).rejects.toBe(boom)
  })

  it('onModuleInit 注册对账队列消费者', () => {
    const { service } = fakeService()
    const { service: jobQueue, start } = fakeQueueService()
    new ReconciliationWorker(jobQueue, service).onModuleInit()

    expect(start).toHaveBeenCalledWith(RECONCILIATION_QUEUE_NAME, expect.any(Function))
  })
})

describe('ReconciliationScheduler', () => {
  it('enqueueDailyJob 用固定调度 id 注册每日 2 点（东八区）重复任务', async () => {
    const { service, queue, upsertJobScheduler } = fakeQueueService()
    const scheduler = new ReconciliationScheduler(service)

    await scheduler.enqueueDailyJob()

    expect(queue).toHaveBeenCalledWith(RECONCILIATION_QUEUE_NAME)
    expect(upsertJobScheduler).toHaveBeenCalledWith(
      'reconcile-daily',
      expect.objectContaining({ pattern: '0 2 * * *', tz: 'Asia/Shanghai' }),
      RECONCILIATION_JOB.Daily,
      {},
    )
  })
})
