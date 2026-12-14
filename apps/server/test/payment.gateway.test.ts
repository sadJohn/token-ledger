import { describe, expect, it, vi } from 'vitest'
import type { AuthService } from '../src/modules/auth/auth.service.js'
import {
  PAYMENT_SUCCESS_EVENT,
  PaymentGateway,
  userRoom,
} from '../src/modules/realtime/payment.gateway.js'

function fakeSocket() {
  return { handshake: { headers: {} }, join: vi.fn(), disconnect: vi.fn() }
}

describe('PaymentGateway', () => {
  it('握手无会话时断开连接', async () => {
    const socket = fakeSocket()
    const gateway = new PaymentGateway({ getSession: async () => null } as unknown as AuthService)

    await gateway.handleConnection(socket as never)

    expect(socket.disconnect).toHaveBeenCalled()
    expect(socket.join).not.toHaveBeenCalled()
  })

  it('握手有会话时加入 user:{id} 房间', async () => {
    const socket = fakeSocket()
    const gateway = new PaymentGateway({
      getSession: async () => ({ id: 'u1', email: 'u1@test.local' }),
    } as unknown as AuthService)

    await gateway.handleConnection(socket as never)

    expect(socket.join).toHaveBeenCalledWith(userRoom('u1'))
  })

  it('emitPaymentSuccess 向用户房间推送 orderNo', () => {
    const gateway = new PaymentGateway({ getSession: async () => null } as unknown as AuthService)
    const emit = vi.fn()
    const to = vi.fn(() => ({ emit }))
    ;(gateway as unknown as { server: unknown }).server = { to }

    gateway.emitPaymentSuccess('u1', 'TL20261213173005000123')

    expect(to).toHaveBeenCalledWith('user:u1')
    expect(emit).toHaveBeenCalledWith(PAYMENT_SUCCESS_EVENT, {
      orderNo: 'TL20261213173005000123',
    })
  })
})
