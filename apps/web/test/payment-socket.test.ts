import { beforeEach, describe, expect, it, vi } from 'vitest'

const on = vi.fn()
const disconnect = vi.fn()
const io = vi.fn(() => ({ on, disconnect }))
vi.mock('socket.io-client', () => ({ io }))

describe('createPaymentSocket', () => {
  beforeEach(() => {
    on.mockClear()
    disconnect.mockClear()
    io.mockClear()
  })

  it('带 Cookie 连接 API 源并支持断开', async () => {
    const { createPaymentSocket } = await import('../src/features/realtime/payment-socket')
    const socket = createPaymentSocket()

    expect(io).toHaveBeenCalledWith('http://localhost:3000', { withCredentials: true })
    socket.disconnect()
    expect(disconnect).toHaveBeenCalled()
  })
})
