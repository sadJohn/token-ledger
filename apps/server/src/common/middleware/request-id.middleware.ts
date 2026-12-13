import { Injectable, type NestMiddleware } from '@nestjs/common'
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'
import { randomUUID } from 'node:crypto'

export const REQUEST_ID_HEADER = 'x-request-id'

/**
 * 为每个请求分配或透传 X-Request-Id，写入响应头与请求头，
 * 供异常过滤器日志串联同一次请求的调用链。
 */
@Injectable()
export class RequestIdMiddleware implements NestMiddleware<NodeRequest, NodeResponse> {
  use(req: NodeRequest, res: NodeResponse, next: () => void): void {
    const incoming = req.headers[REQUEST_ID_HEADER]
    const requestId =
      typeof incoming === 'string' && incoming.length > 0 ? incoming : randomUUID()

    req.headers[REQUEST_ID_HEADER] = requestId
    res.setHeader(REQUEST_ID_HEADER, requestId)
    next()
  }
}