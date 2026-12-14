import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import { Redis } from 'ioredis'
import { ConfigService } from '../../config/config.service.js'

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name)
  private readonly client: Redis

  constructor(private readonly configService: ConfigService) {
    this.client = new Redis(this.configService.get('REDIS_URL'), {
      // BullMQ 要求阻塞命令不被单次请求重试截断，统一关闭按请求重试
      maxRetriesPerRequest: null,
      // Redis 挂起时单条命令 2s 内必须报错，避免单号等同步链路无限等待
      commandTimeout: 2000,
    })
    this.client.on('error', (error: Error) => {
      this.logger.error(`Redis 连接异常: ${error.message}`)
    })
  }

  getClient(): Redis {
    return this.client
  }

  async ping(): Promise<string> {
    return this.client.ping()
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit()
  }
}
