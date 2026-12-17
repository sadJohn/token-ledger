import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import { type JobsOptions, Queue, type RepeatOptions, Worker } from 'bullmq'
import { Redis } from 'ioredis'
import { ConfigService } from '../../config/config.service.js'

/** 队列任务的通用载荷：与具体业务无关，由各业务队列自行约定 data 结构。 */
export interface JobPayload<TData> {
  name: string
  data: TData
}

/**
 * 队列级保留策略：成功/失败任务各保留最近 1000 个（按队列计数，不是按 jobId），
 * 避免 Redis 里的 completed / failed 集合无限增长。属于队列配置而非单次任务配置，
 * 统一挂在 Queue 的 defaultJobOptions 上，业务投递时不再重复声明。
 */
const DEFAULT_JOB_OPTIONS: JobsOptions = {
  removeOnComplete: 1000,
  removeOnFail: 1000,
}

/**
 * BullMQ 的唯一接入点：生产、消费、连接都在这里，业务侧只关心「队列名 + 任务名 + 数据」。
 *
 * - 连接单独建：BullMQ 要求 maxRetriesPerRequest: null，而 RedisService 的
 *   commandTimeout 会打断 Worker 的长阻塞命令，因此不能复用。
 * - 所有 Queue 生产者共用这一条连接；Worker 传入同一实例后，BullMQ 会为阻塞读取
 *   自行复制独立连接并随 worker 关闭释放。
 * - 新增业务任务时只需再 queue / start 一个队列，不需要再 new Redis。
 */
/**
 * 单个业务队列的生产端句柄：队列名在获取时绑定，投递时只需传任务名与数据。
 * 一个队列名全局只创建一个 Queue 实例。
 */
export class JobQueue {
  constructor(private readonly queue: Queue) {}

  async add<TData>(jobName: string, data: TData, options?: JobsOptions): Promise<void> {
    await this.queue.add(jobName, data, options)
  }

  /**
   * 注册/更新重复任务调度器。BullMQ 6 起 `add({ repeat })` 已移除，重复任务必须走
   * upsertJobScheduler；同一 schedulerId 重复调用是幂等的，不会产生多份调度。
   */
  async upsertJobScheduler<TData>(
    schedulerId: string,
    repeatOpts: Omit<RepeatOptions, 'key'>,
    jobName: string,
    data: TData,
  ): Promise<void> {
    await this.queue.upsertJobScheduler(schedulerId, repeatOpts, { name: jobName, data })
  }

  async close(): Promise<void> {
    await this.queue.close()
  }
}

@Injectable()
export class JobQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(JobQueueService.name)
  private readonly connection: Redis
  private readonly queues = new Map<string, JobQueue>()
  private readonly workers: Worker[] = []

  constructor(configService: ConfigService) {
    this.connection = new Redis(configService.get('REDIS_URL'), { maxRetriesPerRequest: null })
  }

  /** 获取某个业务队列的生产端句柄，重复获取返回同一实例。 */
  queue(queueName: string): JobQueue {
    const existing = this.queues.get(queueName)
    if (existing) {
      return existing
    }

    const handle = new JobQueue(
      new Queue(queueName, { connection: this.connection, defaultJobOptions: DEFAULT_JOB_OPTIONS }),
    )
    this.queues.set(queueName, handle)
    return handle
  }

  /**
   * 注册一个业务队列的消费者：一个队列对应一个处理函数，由业务模块按任务名自行分派。
   * 必须在应用启动阶段（onModuleInit）调用，避免 worker 在依赖就绪前抢到任务。
   */
  start<TData>(queueName: string, process: (job: JobPayload<TData>) => Promise<void>): void {
    const worker = new Worker(
      queueName,
      (job) => process({ name: job.name, data: job.data as TData }),
      { connection: this.connection },
    )

    worker.on('failed', (job, error) => {
      this.logger.error(`队列 ${queueName} 任务 ${job?.name ?? 'unknown'} 失败: ${error.message}`)
    })

    this.workers.push(worker)
  }

  async onModuleDestroy(): Promise<void> {
    // 先停消费者再关生产者，最后释放共享连接，避免关闭期间有新命令打到已释放的连接
    await Promise.all(this.workers.map((worker) => worker.close()))
    await Promise.all([...this.queues.values()].map((queue) => queue.close()))
    await this.connection.quit()
  }
}
