import { createFileRoute, Link, Outlet, redirect } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { canAccessAdmin } from '@/features/admin/admin-guard'
import { authClient } from '@/lib/auth-client'

/** 管理员布局：非 ADMIN 角色统一回首页，子页面不再重复校验。 */
export const Route = createFileRoute('/_authenticated/admin')({
  beforeLoad: async () => {
    const { data } = await authClient.getSession()
    const user = (data?.user ?? null) as { role?: string } | null

    if (!canAccessAdmin(user)) {
      throw redirect({ to: '/' })
    }
  },
  component: AdminLayout,
})

function AdminLayout() {
  const { t } = useTranslation()

  return (
    <div>
      <nav className="border-b border-border">
        <div className="mx-auto flex max-w-6xl gap-4 px-6 py-3 text-sm">
          <Link to="/admin/orders" className="text-muted-foreground hover:underline">
            {t('admin.nav.orders')}
          </Link>
          <Link to="/admin/refunds" className="text-muted-foreground hover:underline">
            {t('admin.nav.refunds')}
          </Link>
          <Link to="/admin/reconciliation" className="text-muted-foreground hover:underline">
            {t('admin.nav.reconciliation')}
          </Link>
        </div>
      </nav>
      <Outlet />
    </div>
  )
}
