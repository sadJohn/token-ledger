import { BadRequestException, PayloadTooLargeException } from '@nestjs/common'
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'

const LIMIT_BYTES = 1024 * 1024

/** 表单请求：body 为解码后的键值，rawBody 保留原始编码串供审计。 */
export type FormBodyRequest = Omit<NodeRequest, 'body' | 'rawBody'> & {
  body?: Record<string, string>
  rawBody?: string
}

/**
 * 支付宝异步回调使用 application/x-www-form-urlencoded，需要在进入控制器前解析。
 * 与 json-body 同构：仅处理 urlencoded、1MB 上限、超限 413、解析失败 400。
 */
export function formBodyMiddleware(
  req: NodeRequest,
  _res: NodeResponse,
  next: (err?: unknown) => void,
): void {
  const contentType = req.headers['content-type']?.toLowerCase() ?? ''
  if (!contentType.startsWith('application/x-www-form-urlencoded')) {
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
    const form = req as unknown as FormBodyRequest
    form.rawBody = raw
    try {
      // URLSearchParams 按表单规则解码 + 与空格，业务读取用解码值
      form.body = Object.fromEntries(new URLSearchParams(raw))
    } catch {
      fail(new BadRequestException('INVALID_FORM_BODY'))
      return
    }
    next()
  })

  req.on('error', fail)
}
