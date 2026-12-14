import { Logger } from '@nestjs/common'
import { WebSocketGateway, WebSocketServer } from '@nestjs/websockets'
import type { Server, Socket } from 'socket.io'
import { env } from '../../config/env.js'
import { AuthService } from '../auth/auth.service.js'

/** 支付成功事件名，前端收银台按此订阅。 */
export const PAYMENT_SUCCESS_EVENT = 'payment.success'

/** 每个用户一个房间，支付回调只推送给订单所属用户。 */
export function userRoom(userId: string): string {
  return `user:${userId}`
}

/**
 * 支付事件网关：握手阶段用 Better Auth 会话鉴权，未登录直接断开。
 * CORS 在装饰器求值期读取已通过 zod 校验的 env 常量——WebSocketGateway 无法 DI 注入 ConfigService，
 * 这是「业务层只用 ConfigService」规则的唯一例外。
 */
@WebSocketGateway({
  cors: {
    origin: env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS : true,
    credentials: true,
  },
})
export class PaymentGateway {
  private readonly logger = new Logger(PaymentGateway.name)

  @WebSocketServer()
  server!: Server

  constructor(private readonly authService: AuthService) {}

  async handleConnection(socket: Socket): Promise<void> {
    const session = await this.authService.getSession(socket.handshake.headers)
    if (!session) {
      socket.disconnect(true)
      return
    }

    await socket.join(userRoom(session.id))
    this.logger.log(`用户 ${session.id} 已连接支付事件通道`)
  }

  /** 供 Phase 3 支付回调在事务提交后调用，向前端收银台推送支付成功。 */
  emitPaymentSuccess(userId: string, orderNo: string): void {
    this.server.to(userRoom(userId)).emit(PAYMENT_SUCCESS_EVENT, { orderNo })
  }
}
