import type { RefundRequest, RefundResult } from '@repo/shared'
import { centsToYuan, refundRequestSchema, yuanToCents } from '@repo/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type SubmitEvent, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useIdempotencyKey } from '@/hooks/use-idempotency-key'
import { adminOrdersQueryKey } from '../orders/api'
import {
  adminRefundableQueryKey,
  adminRefundsQueryKey,
  getRefundableApi,
  postRefundApi,
} from './api'
import { acceptYuanInput, exceedsRefundable } from './refund-amount'

interface RefundDialogProps {
  orderNo: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface FormErrors {
  amount?: string
  reason?: string
}

export function RefundDialog({ orderNo, open, onOpenChange }: RefundDialogProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const idempotencyKeyControl = useIdempotencyKey()
  const [amountYuan, setAmountYuan] = useState('')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<FormErrors>({})

  const quoteQuery = useQuery({
    queryKey: adminRefundableQueryKey(orderNo ?? ''),
    queryFn: () => getRefundableApi(orderNo ?? ''),
    enabled: open && Boolean(orderNo),
  })

  useEffect(() => {
    if (open && quoteQuery.data && amountYuan === '') {
      setAmountYuan(centsToYuan(quoteQuery.data.refundableAmountCents))
    }
  }, [open, quoteQuery.data, amountYuan])

  const refundMutation = useMutation<RefundResult, Error, RefundRequest>({
    mutationFn: postRefundApi,
    onSuccess: async () => {
      idempotencyKeyControl.clear()
      toast.success(t('admin.refund.success'))
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminOrdersQueryKey }),
        queryClient.invalidateQueries({ queryKey: adminRefundsQueryKey }),
      ])
      onOpenChange(false)
    },
    onError: (error) => {
      toast.error(error.message)
    },
  })

  if (!orderNo) {
    return null
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (!orderNo) {
      return
    }

    const nextErrors: FormErrors = {}
    const trimmedAmount = amountYuan.trim()
    let refundAmountCents: number
    try {
      refundAmountCents = yuanToCents(trimmedAmount)
    } catch {
      nextErrors.amount = t('admin.refund.errors.amount')
      setErrors(nextErrors)
      return
    }

    const parsed = refundRequestSchema.safeParse({
      orderNo,
      refundAmountCents,
      reason,
      idempotencyKey: idempotencyKeyControl.getOrCreate(),
    })
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'refundAmountCents' && !nextErrors.amount) {
          nextErrors.amount = t('admin.refund.errors.amount')
        }
        if (issue.path[0] === 'reason' && !nextErrors.reason) {
          nextErrors.reason = t('admin.refund.errors.reason')
        }
      }
      setErrors(nextErrors)
      return
    }

    const refundableAmountCents = quoteQuery.data?.refundableAmountCents
    if (
      refundableAmountCents !== undefined &&
      exceedsRefundable(parsed.data.refundAmountCents, refundableAmountCents)
    ) {
      nextErrors.amount = t('admin.refund.errors.amount_exceeds', {
        amount: centsToYuan(refundableAmountCents),
      })
      setErrors(nextErrors)
      return
    }

    setErrors({})
    refundMutation.mutate(parsed.data)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('admin.refund.dialog_title')}</DialogTitle>
          <DialogDescription className="font-mono text-xs">{orderNo}</DialogDescription>
        </DialogHeader>

        {quoteQuery.isPending ? (
          <p className="text-sm text-muted-foreground">{t('common.loading')}</p>
        ) : null}
        {quoteQuery.error ? (
          <p className="text-sm text-destructive">{quoteQuery.error.message}</p>
        ) : null}
        {quoteQuery.data ? (
          <dl className="grid grid-cols-2 gap-2 rounded-md border p-3 text-sm">
            <dt className="text-muted-foreground">{t('admin.refund.refundable_amount')}</dt>
            <dd className="text-right font-medium">
              ¥{centsToYuan(quoteQuery.data.refundableAmountCents)}
            </dd>
            <dt className="text-muted-foreground">{t('admin.refund.required_points')}</dt>
            <dd className="text-right">{quoteQuery.data.requiredPoints}</dd>
            <dt className="text-muted-foreground">{t('admin.refund.points_balance')}</dt>
            <dd className="text-right">{quoteQuery.data.pointsBalance}</dd>
            <dt className="text-muted-foreground">{t('admin.refund.subscription_expires')}</dt>
            <dd className="text-right">
              {quoteQuery.data.subscriptionExpiresAt
                ? new Date(quoteQuery.data.subscriptionExpiresAt).toLocaleDateString()
                : '—'}
            </dd>
          </dl>
        ) : null}

        <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="refund-amount">{t('admin.refund.amount_yuan')}</Label>
            <Input
              id="refund-amount"
              inputMode="decimal"
              value={amountYuan}
              aria-invalid={Boolean(errors.amount)}
              onChange={(event) =>
                setAmountYuan((previous) => acceptYuanInput(previous, event.target.value))
              }
              onFocus={(event) => event.currentTarget.select()}
            />
            {errors.amount ? <p className="text-xs text-destructive">{errors.amount}</p> : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="refund-reason">{t('admin.refund.reason')}</Label>
            <Textarea
              id="refund-reason"
              value={reason}
              aria-invalid={Boolean(errors.reason)}
              placeholder={t('admin.refund.reason_placeholder')}
              onChange={(event) => setReason(event.target.value)}
            />
            {errors.reason ? <p className="text-xs text-destructive">{errors.reason}</p> : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={refundMutation.isPending}
              onClick={() => onOpenChange(false)}
            >
              {t('admin.common.cancel')}
            </Button>
            <Button type="submit" disabled={refundMutation.isPending}>
              {refundMutation.isPending ? t('admin.refund.submitting') : t('admin.refund.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
