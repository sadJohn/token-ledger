import { Injectable, type NestMiddleware } from '@nestjs/common'
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'

/**
 * 基础安全响应头。这里只用零依赖方式设置通用项；
 * 未设置 CSP，避免后续接入 Scalar/Swagger 等 HTML 页面时被误伤，需要时再按场景添加。
 */
const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-DNS-Prefetch-Control': 'off',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
}

/** 供 Nest 中间件与 main.ts 的 /api/auth 分派共用，保证所有响应头一致。 */
export function applySecurityHeaders(res: NodeResponse): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(name, value)
  }
}

@Injectable()
export class SecurityHeadersMiddleware implements NestMiddleware<NodeRequest, NodeResponse> {
  use(_req: NodeRequest, res: NodeResponse, next: () => void): void {
    applySecurityHeaders(res)
    next()
  }
}
