import type { ProductDto } from '@repo/shared'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ProductGrid } from '../features/catalog/product-grid'
import { useProducts } from '../features/catalog/query'

export const Route = createFileRoute('/')({
  component: HomePage,
})

function HomePage() {
  const { t } = useTranslation()
  const { data, error, isPending } = useProducts()

  useEffect(() => {
    if (error) {
      toast.error(error.message)
    }
  }, [error])

  // Task 8 接入下单与收银台，当前仅保留回调入口
  const handleBuy = (_product: ProductDto): void => undefined

  return (
    <section className="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{t('catalog.title')}</h1>
      {isPending ? (
        <p className="text-neutral-400">{t('common.loading')}</p>
      ) : (
        <ProductGrid products={data ?? []} onBuy={handleBuy} />
      )}
    </section>
  )
}
