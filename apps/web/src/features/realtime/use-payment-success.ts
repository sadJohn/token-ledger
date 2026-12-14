import { useEffect, useEffectEvent } from 'react'
import {
  createPaymentSocket,
  PAYMENT_SUCCESS_EVENT,
  type PaymentSuccessPayload,
} from './payment-socket'

/** 收银台打开期间订阅支付成功事件，回调通过 Effect Event 始终读取最新版本。 */
export function usePaymentSuccess(orderNo: string | null, onSuccess: () => void): void {
  const handleSuccess = useEffectEvent(onSuccess)

  useEffect(() => {
    if (!orderNo) {
      return
    }

    const socket = createPaymentSocket()
    socket.on(PAYMENT_SUCCESS_EVENT, (payload: PaymentSuccessPayload) => {
      if (payload.orderNo === orderNo) {
        handleSuccess()
      }
    })

    return () => {
      socket.disconnect()
    }
  }, [orderNo])
}
