import { performance } from 'node:perf_hooks'
import { Injectable, Logger, type NestMiddleware } from '@nestjs/common'
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'
import { REQUEST_ID_HEADER } from './request-id.middleware.js'

/**
 * 访问日志中间件：请求结束时记录方法、路径、状态码与耗时，并带上 requestId。
 * 需在 RequestIdMiddleware 之后注册，保证 requestId 已生成。
 */
const accessLogger = new Logger('HTTP')

/** 注册请求结束日志；供 Nest 中间件与 main.ts 的 /api/auth 分派共用。 */
export function recordAccessLog(req: NodeRequest, res: NodeResponse): void {
  const start = performance.now()

  res.on('finish', () => {
    const requestId = req.headers[REQUEST_ID_HEADER] ?? '-'
    const duration = Math.round(performance.now() - start)
    const line = `[${requestId}] ${req.method ?? '-'} ${req.url ?? '-'} ${res.statusCode} ${duration}ms`

    if (res.statusCode >= 500) {
      accessLogger.error(line)
    } else if (res.statusCode >= 400) {
      accessLogger.warn(line)
    } else {
      accessLogger.log(line)
    }
  })
}

@Injectable()
export class AccessLogMiddleware implements NestMiddleware<NodeRequest, NodeResponse> {
  use(req: NodeRequest, res: NodeResponse, next: () => void): void {
    recordAccessLog(req, res)
    next()
  }
}
