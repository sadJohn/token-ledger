import type { OrderDto, ProductDto } from '@repo/shared'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ProductGrid } from '@/features/catalog/product-grid'
import { useProducts } from '@/features/catalog/query'
import { CashierDialog } from '@/features/checkout/cashier-dialog'
import { postOrdersApi } from '@/features/orders/api'
import { postPagePayApi } from '@/features/payments/api'
import { useSingleFlight } from '@/hooks/use-single-flight'
import { authClient } from '@/lib/auth-client'
import { navigateSafely } from '@/lib/safe-redirect'

export const Route = createFileRoute('/')({
  component: HomePage,
})

interface CheckoutState {
  order: OrderDto
  payUrl: string
}

function HomePage() {
  const { t } = useTranslation()
  const router = useRouter()
  const { data: session } = authClient.useSession()
  const { data, error, isPending } = useProducts()
  const [checkout, setCheckout] = useState<CheckoutState | null>(null)
  const { run: runBuy } = useSingleFlight()

  useEffect(() => {
    if (error) {
      toast.error(error.message)
    }
  }, [error])

  async function handleBuy(product: ProductDto): Promise<void> {
    if (!session) {
      const search = new URLSearchParams({ next: '/' })
      await navigateSafely(router, `/login?${search.toString()}`)
      return
    }

    await runBuy(async () => {
      try {
        const order = await postOrdersApi({ productId: product.id })
        const { payUrl } = await postPagePayApi(order.orderNo)
        window.open(payUrl, '_blank', 'noopener')
        setCheckout({ order, payUrl })
      } catch (cause) {
        toast.error(cause instanceof Error ? cause.message : t('common.internal_error'))
      }
    })
  }

  return (
    <section className="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{t('catalog.title')}</h1>
      {isPending ? (
        <p className="text-muted-foreground">{t('common.loading')}</p>
      ) : (
        <ProductGrid products={data ?? []} onBuy={handleBuy} />
      )}
      {checkout && (
        <CashierDialog
          order={checkout.order}
          payUrl={checkout.payUrl}
          open
          onOpenChange={(open) => {
            if (!open) {
              setCheckout(null)
            }
          }}
        />
      )}
    </section>
  )
}
