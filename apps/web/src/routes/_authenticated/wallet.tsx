import { createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useWallet } from '@/features/wallet/api'
import { ConcurrencyPanel } from '@/features/wallet/concurrency-panel'
import { PlaygroundPanel } from '@/features/wallet/playground-panel'

export const Route = createFileRoute('/_authenticated/wallet')({
  component: WalletPage,
})

function WalletPage() {
  const { t } = useTranslation()
  const walletQuery = useWallet(true)

  useEffect(() => {
    if (walletQuery.error) {
      toast.error(walletQuery.error.message)
    }
  }, [walletQuery.error])

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{t('wallet.title')}</h1>

      <Card>
        <CardHeader>
          <CardTitle>{t('wallet.balance')}</CardTitle>
        </CardHeader>
        <CardContent>
          {walletQuery.isPending ? (
            <p className="text-muted-foreground">{t('common.loading')}</p>
          ) : (
            <>
              <p className="text-3xl font-semibold">{walletQuery.data?.balance ?? 0}</p>
              {walletQuery.data?.subscriptionExpiresAt && (
                <p className="mt-2 text-sm text-muted-foreground">
                  {t('wallet.subscription_expires')}：
                  {new Date(walletQuery.data.subscriptionExpiresAt).toLocaleDateString()}
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <PlaygroundPanel onSettled={() => void walletQuery.refetch()} />
      <ConcurrencyPanel onSettled={() => void walletQuery.refetch()} />
    </section>
  )
}
