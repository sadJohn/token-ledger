import type { ProductDto } from '@repo/shared'
import { centsToYuan } from '@repo/shared'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

interface ProductGridProps {
  products: ProductDto[]
  onBuy: (product: ProductDto) => void
}

export function ProductGrid({ products, onBuy }: ProductGridProps) {
  const { t } = useTranslation()

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {products.map((product) => (
        <Card key={product.id}>
          <CardHeader>
            <Badge variant="outline" className="w-fit">
              {t(`catalog.type.${product.type}`)}
            </Badge>
            <CardTitle className="text-xl">{t(product.nameKey)}</CardTitle>
          </CardHeader>
          <CardContent className="mt-auto flex flex-col gap-4">
            <p className="text-3xl font-semibold tracking-tight">
              ¥{centsToYuan(product.priceCents)}
            </p>
            <Button onClick={() => onBuy(product)}>{t('catalog.buy')}</Button>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
