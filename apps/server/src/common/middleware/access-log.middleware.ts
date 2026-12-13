import { performance } from 'node:perf_hooks'
import { Injectable, Logger, type NestMiddleware } from '@nestjs/common'
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'
import { REQUEST_ID_HEADER } from './request-id.middleware.js'

/**
 * 访问日志中间件：请求结束时记录方法、路径、状态码与耗时，并带上 requestId。
 * 需在 RequestIdMiddleware 之后注册，保证 requestId 已生成。
 */
@Injectable()
export class AccessLogMiddleware implements NestMiddleware<NodeRequest, NodeResponse> {
  private readonly logger = new Logger('HTTP')

  use(req: NodeRequest, res: NodeResponse, next: () => void): void {
    const start = performance.now()

    res.on('finish', () => {
      const requestId = req.headers[REQUEST_ID_HEADER] ?? '-'
      const duration = Math.round(performance.now() - start)
      const line = `[${requestId}] ${req.method ?? '-'} ${req.url ?? '-'} ${res.statusCode} ${duration}ms`

      if (res.statusCode >= 500) {
        this.logger.error(line)
      } else if (res.statusCode >= 400) {
        this.logger.warn(line)
      } else {
        this.logger.log(line)
      }
    })

    next()
  }
}
