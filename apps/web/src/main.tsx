import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { queryClient } from './lib/query-client'
import { initTheme } from './lib/theme'
import { router } from './router'
import './i18n'
import './styles/index.css'

initTheme()

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Root element #root not found')
}

async function bootstrap(root: HTMLElement) {
  if (import.meta.env.DEV) {
    const { scan } = await import('react-scan')
    scan()
  }

  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  )
}

void bootstrap(rootElement)
