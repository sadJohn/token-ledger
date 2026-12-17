import { Link, useRouter } from '@tanstack/react-router'
import { MoonIcon, SunIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { canAccessAdmin } from '@/features/admin/admin-guard'
import { authClient } from '@/lib/auth-client'
import { useTheme } from '@/lib/theme'

export function SiteHeader() {
  const { t } = useTranslation()
  const router = useRouter()
  const { data: session } = authClient.useSession()
  const isAdmin = canAccessAdmin((session?.user ?? null) as { role?: string } | null)
  const { theme, toggleTheme } = useTheme()
  const isDark = theme === 'dark'
  const themeLabel = isDark ? t('nav.theme_to_light') : t('nav.theme_to_dark')

  async function handleSignOut(): Promise<void> {
    await authClient.signOut()
    await router.invalidate()
  }

  return (
    <header className="border-b border-border">
      <nav className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
        <Link to="/" className="text-lg font-semibold tracking-tight">
          TokenLedger
        </Link>
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={themeLabel}
            title={themeLabel}
            onClick={toggleTheme}
          >
            {isDark ? <SunIcon /> : <MoonIcon />}
          </Button>
          {session ? (
            <>
              <span className="text-sm text-muted-foreground">
                {session.user.name || session.user.email}
              </span>
              {isAdmin && (
                <Link to="/admin/orders" className="text-sm text-muted-foreground hover:underline">
                  {t('nav.admin')}
                </Link>
              )}
              <Link to="/wallet" className="text-sm text-muted-foreground hover:underline">
                {t('nav.wallet')}
              </Link>
              <Button variant="outline" size="sm" onClick={handleSignOut}>
                {t('nav.logout')}
              </Button>
            </>
          ) : (
            <Button asChild variant="outline" size="sm">
              <Link to="/login">{t('nav.login')}</Link>
            </Button>
          )}
        </div>
      </nav>
    </header>
  )
}
