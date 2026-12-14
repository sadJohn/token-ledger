import { createRootRouteWithContext, Outlet } from '@tanstack/react-router'
import { Toaster } from 'sonner'
import { SiteHeader } from '@/components/site-header'
import type { RouterContext } from '@/router'

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
})

function RootLayout() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <Outlet />
      <Toaster richColors />
    </main>
  )
}
