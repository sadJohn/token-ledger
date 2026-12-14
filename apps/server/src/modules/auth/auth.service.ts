import type { IncomingHttpHeaders } from 'node:http'
import { Injectable } from '@nestjs/common'
import { fromNodeHeaders } from 'better-auth/node'
import { auth } from './auth.js'

/** 守卫与业务层只依赖最小用户信息，不向外暴露 Better Auth 的完整会话对象。 */
export interface SessionUser {
  id: string
  email: string
}

@Injectable()
export class AuthService {
  /** 读取当前请求的会话；未登录或会话过期一律返回 null，由调用方决定如何处理。 */
  async getSession(headers: IncomingHttpHeaders): Promise<SessionUser | null> {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(headers) })
    if (!session) {
      return null
    }

    return { id: session.user.id, email: session.user.email }
  }
}
