import type { OrderDto } from '@repo/shared'
import { centsToYuan } from '@repo/shared'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { orderStatusMessageKey } from '@/features/orders/order-status'
import { usePaymentSuccess } from '@/features/realtime/use-payment-success'

interface CashierDialogProps {
  order: OrderDto
  payUrl: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function CashierDialog({ order, payUrl, open, onOpenChange }: CashierDialogProps) {
  const { t } = useTranslation()
  const [remainingSeconds, setRemainingSeconds] = useState(() => secondsUntil(order.expiredAt))

  usePaymentSuccess(order.orderNo, () => {
    toast.success(t('cashier.success'))
    onOpenChange(false)
  })

  useEffect(() => {
    if (!open) {
      return
    }

    setRemainingSeconds(secondsUntil(order.expiredAt))
    const timer = setInterval(() => {
      setRemainingSeconds(secondsUntil(order.expiredAt))
    }, 1000)

    return () => clearInterval(timer)
  }, [open, order.expiredAt])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('cashier.title')}</DialogTitle>
          <DialogDescription className="sr-only">{order.orderNo}</DialogDescription>
        </DialogHeader>

        <dl className="flex flex-col gap-3 text-sm">
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted-foreground">{t('cashier.order_no')}</dt>
            <dd className="font-mono text-xs">{order.orderNo}</dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted-foreground">{t('cashier.amount')}</dt>
            <dd className="text-lg font-semibold">¥{centsToYuan(order.amountCents)}</dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted-foreground">{t('cashier.status')}</dt>
            <dd>
              <Badge variant="outline">{t(orderStatusMessageKey(order.status))}</Badge>
            </dd>
          </div>
        </dl>

        <Button asChild className="w-full">
          <a href={payUrl} target="_blank" rel="noreferrer">
            {t('cashier.open_alipay')}
          </a>
        </Button>

        {order.status === 'PENDING' && (
          <p className="text-center text-sm text-muted-foreground">
            {remainingSeconds > 0
              ? t('cashier.waiting', { time: formatDuration(remainingSeconds) })
              : t('cashier.expired')}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}

function secondsUntil(expiredAt: string): number {
  return Math.max(0, Math.floor((new Date(expiredAt).getTime() - Date.now()) / 1000))
}

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}
