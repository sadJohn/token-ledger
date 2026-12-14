import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { authClient } from '@/lib/auth-client'
import { navigateSafely } from '@/lib/safe-redirect'

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): { next?: string } => ({
    next: typeof search.next === 'string' ? search.next : undefined,
  }),
  component: LoginPage,
})

type PendingAction = 'signIn' | 'signUp' | null

function LoginPage() {
  const { t } = useTranslation()
  const router = useRouter()
  const search = Route.useSearch()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState<PendingAction>(null)

  async function authenticate(action: Exclude<PendingAction, null>): Promise<void> {
    setPending(action)
    try {
      const result =
        action === 'signIn'
          ? await authClient.signIn.email({ email, password })
          : await authClient.signUp.email({ email, password, name: email })

      if (result.error) {
        toast.error(result.error.message ?? t('auth.failed'))
        return
      }

      await router.invalidate()
      await navigateSafely(router, search.next)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t('auth.failed'))
    } finally {
      setPending(null)
    }
  }

  return (
    <section className="mx-auto flex max-w-md flex-col px-6 py-24">
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl tracking-tight">{t('auth.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              void authenticate('signIn')
            }}
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email">{t('auth.email')}</Label>
              <Input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="password">{t('auth.password')}</Label>
              <Input
                id="password"
                type="password"
                required
                minLength={8}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            <Button type="submit" disabled={pending !== null} className="w-full">
              {pending === 'signIn' ? t('common.loading') : t('auth.signIn')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending !== null}
              onClick={() => void authenticate('signUp')}
              className="w-full"
            >
              {pending === 'signUp' ? t('common.loading') : t('auth.signUp')}
            </Button>
          </form>
        </CardContent>
      </Card>
    </section>
  )
}
