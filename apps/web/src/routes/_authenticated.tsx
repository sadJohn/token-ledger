import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { authClient } from '@/lib/auth-client'

/** 登录态布局路由：所有需要登录的页面挂在 _authenticated 下，未登录统一跳转登录页。 */
export const Route = createFileRoute('/_authenticated')({
  beforeLoad: async ({ location }) => {
    const { data } = await authClient.getSession()

    if (!data) {
      throw redirect({
        to: '/login',
        search: { next: `${location.pathname}${location.searchStr}` },
      })
    }
  },
  component: AuthenticatedLayout,
})

function AuthenticatedLayout() {
  return <Outlet />
}
