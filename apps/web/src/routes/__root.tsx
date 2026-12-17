import { createRootRouteWithContext, Outlet } from '@tanstack/react-router'
import { Toaster } from 'sonner'
import { SiteHeader } from '@/components/site-header'
import { useTheme } from '@/lib/theme'
import type { RouterContext } from '@/router'

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
})

function RootLayout() {
  const { theme } = useTheme()

  return (
    <main className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <Outlet />
      <Toaster richColors theme={theme} />
    </main>
  )
}
