import type { ProductDto } from '@repo/shared'
import { centsToYuan } from '@repo/shared'
import { useTranslation } from 'react-i18next'

interface ProductGridProps {
  products: ProductDto[]
  onBuy: (product: ProductDto) => void
}

export function ProductGrid({ products, onBuy }: ProductGridProps) {
  const { t } = useTranslation()

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {products.map((product) => (
        <article
          key={product.id}
          className="flex flex-col gap-4 rounded-xl border border-neutral-800 bg-neutral-900/60 p-6"
        >
          <span className="w-fit rounded-full border border-neutral-700 px-3 py-1 text-xs text-neutral-400">
            {t(`catalog.type.${product.type}`)}
          </span>
          <h2 className="text-xl font-medium">{t(product.nameKey)}</h2>
          <p className="text-3xl font-semibold tracking-tight">
            ¥{centsToYuan(product.priceCents)}
          </p>
          <button
            type="button"
            onClick={() => onBuy(product)}
            className="mt-auto rounded-lg bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-950 transition hover:bg-white"
          >
            {t('catalog.buy')}
          </button>
        </article>
      ))}
    </div>
  )
}
