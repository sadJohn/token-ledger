import { createRootRouteWithContext, Outlet } from '@tanstack/react-router'

export const Route = createRootRouteWithContext<Record<string, never>>()({
  component: RootLayout,
})

function RootLayout() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <Outlet />
    </main>
  )
}
