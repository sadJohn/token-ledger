import { io, type Socket } from 'socket.io-client'
import { apiBaseUrl } from '@/lib/api-client'

/** 与 apps/server PaymentGateway 的事件名保持一致，收银台按此订阅支付成功。 */
export const PAYMENT_SUCCESS_EVENT = 'payment.success'

export interface PaymentSuccessPayload {
  orderNo: string
}

/** Socket.IO 握手需要携带 Better Auth 会话 Cookie，因此显式开启 withCredentials。 */
export function createPaymentSocket(): Socket {
  return io(new URL(apiBaseUrl).origin, { withCredentials: true })
}
