import { BadRequestException, PayloadTooLargeException } from '@nestjs/common'
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'

const LIMIT_BYTES = 1024 * 1024

/**
 * 极简 JSON body 中间件：main.ts 关闭 Nest 默认 body parser 后，
 * Better Auth 之外的路径仍需在进入控制器前得到 req.body。
 * 仅处理 application/json，超限返回 413，非法 JSON 返回 400。
 */
export function jsonBodyMiddleware(
  req: NodeRequest,
  _res: NodeResponse,
  next: (err?: unknown) => void,
): void {
  const contentType = req.headers['content-type']?.toLowerCase() ?? ''
  if (!contentType.startsWith('application/json')) {
    next()
    return
  }

  const chunks: Buffer[] = []
  let size = 0
  let finished = false

  const fail = (error: unknown): void => {
    if (finished) return
    finished = true
    next(error)
  }

  req.on('data', (chunk: Buffer) => {
    if (finished) return
    size += chunk.length
    // 超限后立刻停止累积，避免恶意大包持续占用内存
    if (size > LIMIT_BYTES) {
      req.pause()
      fail(new PayloadTooLargeException())
      return
    }
    chunks.push(chunk)
  })

  req.on('end', () => {
    if (finished) return
    finished = true
    const raw = Buffer.concat(chunks).toString('utf8')
    if (raw.trim() === '') {
      req.body = {}
      next()
      return
    }
    try {
      req.body = JSON.parse(raw)
    } catch {
      next(new BadRequestException('INVALID_JSON'))
      return
    }
    next()
  })

  req.on('error', fail)
}
