import { centsToYuan } from '@repo/shared'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { getOrderApi, orderQueryKey } from '@/features/orders/api'
import { orderStatusMessageKey } from '@/features/orders/order-status'

export const Route = createFileRoute('/checkout/result')({
  validateSearch: (search: Record<string, unknown>) => ({
    outTradeNo: typeof search.out_trade_no === 'string' ? search.out_trade_no : undefined,
  }),
  component: CheckoutResultPage,
})

function CheckoutResultPage() {
  const { t } = useTranslation()
  const { outTradeNo } = Route.useSearch()
  const {
    data: order,
    error,
    isPending,
  } = useQuery({
    queryKey: orderQueryKey(outTradeNo ?? ''),
    queryFn: () => getOrderApi(outTradeNo ?? ''),
    enabled: Boolean(outTradeNo),
  })

  return (
    <section className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">{t('result.title')}</h1>

      {!outTradeNo && <p className="text-muted-foreground">{t('result.missing_order')}</p>}
      {outTradeNo && isPending && <p className="text-muted-foreground">{t('common.loading')}</p>}
      {outTradeNo && error && <p className="text-destructive">{error.message}</p>}
      {order && (
        <Card>
          <CardContent className="flex flex-col gap-3 text-sm">
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground">{t('cashier.order_no')}</span>
              <span className="font-mono text-xs">{order.orderNo}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground">{t('cashier.amount')}</span>
              <span className="text-lg font-semibold">¥{centsToYuan(order.amountCents)}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground">{t('cashier.status')}</span>
              <Badge variant="outline">{t(orderStatusMessageKey(order.status))}</Badge>
            </div>
          </CardContent>
        </Card>
      )}

      <Link to="/" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        {t('result.back')}
      </Link>
    </section>
  )
}
