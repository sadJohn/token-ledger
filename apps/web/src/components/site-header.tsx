import { Link, useRouter } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { authClient } from '../lib/auth-client'

export function SiteHeader() {
  const { t } = useTranslation()
  const router = useRouter()
  const { data: session } = authClient.useSession()

  async function handleSignOut(): Promise<void> {
    await authClient.signOut()
    await router.invalidate()
  }

  return (
    <header className="border-b border-neutral-800">
      <nav className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
        <Link to="/" className="text-lg font-semibold tracking-tight">
          TokenLedger
        </Link>
        {session ? (
          <div className="flex items-center gap-3">
            <span className="text-sm text-neutral-400">
              {session.user.name || session.user.email}
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-lg border border-neutral-700 px-3 py-1.5 text-sm transition hover:border-neutral-500"
            >
              {t('nav.logout')}
            </button>
          </div>
        ) : (
          <a
            href="/login"
            className="rounded-lg border border-neutral-700 px-3 py-1.5 text-sm transition hover:border-neutral-500"
          >
            {t('nav.login')}
          </a>
        )}
      </nav>
    </header>
  )
}
