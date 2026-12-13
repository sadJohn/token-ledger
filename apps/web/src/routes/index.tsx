import { createFileRoute } from '@tanstack/react-router'
import { Coins } from 'lucide-react'

export const Route = createFileRoute('/')({
  component: HomePage,
})

function HomePage() {
  return (
    <section className="mx-auto flex max-w-3xl flex-col items-start gap-4 px-6 py-24">
      <span className="inline-flex items-center gap-2 rounded-full border border-neutral-800 px-3 py-1 text-sm text-neutral-400">
        <Coins className="size-4" />
        Phase 1
      </span>
      <h1 className="text-4xl font-semibold tracking-tight">TokenLedger</h1>
      <p className="max-w-xl text-neutral-400">
        基础设施已就绪：共享契约、数据库迁移、Redis 与认证服务均已接入。统一请求层、i18n
        与业务页面将在后续任务中补齐。
      </p>
    </section>
  )
}
