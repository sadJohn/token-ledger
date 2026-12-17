import type { PlaygroundResult } from '@repo/shared'
import { type SubmitEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useIdempotencyKey } from '@/hooks/use-idempotency-key'
import { useSingleFlight } from '@/hooks/use-single-flight'
import { postPlaygroundCompletionsApi } from './api'

interface PlaygroundPanelProps {
  onSettled: () => void
}

export function PlaygroundPanel({ onSettled }: PlaygroundPanelProps) {
  const { t } = useTranslation()
  const [prompt, setPrompt] = useState('')
  const [points, setPoints] = useState(10)
  const [result, setResult] = useState<PlaygroundResult | null>(null)
  const idempotencyKey = useIdempotencyKey()
  const { pending, run } = useSingleFlight()

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    await run(async () => {
      try {
        const response = await postPlaygroundCompletionsApi({
          prompt,
          points,
          idempotencyKey: idempotencyKey.getOrCreate(),
        })
        setResult(response)
        toast.success(t('wallet.playground.reply', { points: response.chargedPoints }))
      } catch (cause) {
        toast.error(cause instanceof Error ? cause.message : t('common.internal_error'))
      } finally {
        // 意图结束后清空：用户下一次点“运行”属于新意图，必须用新键正常扣费
        idempotencyKey.clear()
        onSettled()
      }
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('wallet.playground.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-4" onSubmit={(event) => void handleSubmit(event)}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="playground-prompt">{t('wallet.playground.prompt')}</Label>
            <Textarea
              id="playground-prompt"
              required
              maxLength={2000}
              rows={4}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="playground-points">{t('wallet.playground.points')}</Label>
            <Input
              id="playground-points"
              type="number"
              min={1}
              max={1_000_000}
              required
              value={points}
              onChange={(event) => setPoints(Number(event.target.value))}
            />
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? t('common.loading') : t('wallet.playground.run')}
          </Button>
          {result && (
            <p className="text-sm text-muted-foreground">
              {t(result.replyKey, { points: result.chargedPoints })}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  )
}
