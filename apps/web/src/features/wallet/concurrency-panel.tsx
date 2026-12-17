import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useSingleFlight } from '@/hooks/use-single-flight'
import { newIdempotencyKey } from '@/lib/utils'
import { postPlaygroundCompletionsApi } from './api'

interface ConcurrencyPanelProps {
  onSettled: () => void
}

interface ConcurrencySummary {
  success: number
  failed: number
}

export function ConcurrencyPanel({ onSettled }: ConcurrencyPanelProps) {
  const { t } = useTranslation()
  const [count, setCount] = useState(10)
  const [points, setPoints] = useState(10)
  const [summary, setSummary] = useState<ConcurrencySummary | null>(null)
  const { pending, run } = useSingleFlight()

  async function handleRun(): Promise<void> {
    await run(async () => {
      const settled = await Promise.allSettled(
        Array.from({ length: count }, () =>
          // 压测的每个请求都必须用独立幂等键，否则服务端去重会让 N 次请求塌缩成一次扣减
          postPlaygroundCompletionsApi({
            prompt: 'concurrency',
            points,
            idempotencyKey: newIdempotencyKey(),
          }),
        ),
      )
      const success = settled.filter((item) => item.status === 'fulfilled').length
      const failed = settled.length - success
      setSummary({ success, failed })
      toast.info(t('wallet.concurrency.result', { success, failed }))
      onSettled()
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('wallet.concurrency.title')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="concurrency-count">{t('wallet.concurrency.count')}</Label>
          <Input
            id="concurrency-count"
            type="number"
            min={1}
            max={100}
            value={count}
            onChange={(event) => setCount(Number(event.target.value))}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="concurrency-points">{t('wallet.playground.points')}</Label>
          <Input
            id="concurrency-points"
            type="number"
            min={1}
            max={1_000_000}
            value={points}
            onChange={(event) => setPoints(Number(event.target.value))}
          />
        </div>
        <Button type="button" variant="outline" disabled={pending} onClick={() => void handleRun()}>
          {pending ? t('common.loading') : t('wallet.concurrency.run')}
        </Button>
        {summary && (
          <p className="text-sm text-muted-foreground">
            {t('wallet.concurrency.result', { success: summary.success, failed: summary.failed })}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
