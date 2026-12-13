import { createRootRouteWithContext, Outlet } from '@tanstack/react-router'
import { Toaster } from 'sonner'
import type { RouterContext } from '../router'

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
})

function RootLayout() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <Outlet />
      <Toaster richColors />
    </main>
  )
}
