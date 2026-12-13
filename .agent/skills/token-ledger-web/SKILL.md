---

name: token-ledger-web
description: Follow TokenLedger web conventions for routing, ky interceptors, i18n fallback, money display and realtime. Use when building or editing apps/web. Do not use for backend-only changes.
---

# TokenLedger 前端约定

改动 `apps/web/**` 前按本清单执行。

## 目录与路由

- 路由是文件式的，页面放 `src/routes/`；`routeTree.gen.ts` 由插件生成，**禁止手改**。
- 业务代码按域放 `src/features/<domain>/{api,hooks,components}`，通用组件放 `src/components/ui`。
- 跨包引用只用 `@repo/shared`；禁止引用 `@repo/db`；禁止用 `@/` 穿透到其他包。

## 请求与错误

- 统一走 `lib/api-client.ts`（ky），在拦截器里解析信封 `{ code, messageKey, message, data }`。
- `code !== 'SUCCESS'` 时抛错：优先用 `messageKey` 走本地 i18n，缺失才回退后端 `message`，统一用 `sonner` 展示。
- 所有服务端数据用 TanStack Query，query key 按域统一定义；禁止把接口数据放进 zustand。
- zustand 只存主题、弹窗、侧边栏等纯 UI 状态。

## 表单

- React Hook Form + `zodResolver`，schema 必须来自 `@repo/shared`，禁止在前端另写一份。
- 校验错误按 `path` 映射到字段，`messageKey` 走 i18n。

## 金额与时间

- 接口与状态里一律「分」整数；只在展示层转元：`new Big(cents).div(100).toFixed(2)`。
- 提交时元转分用 `new Big(yuan).times(100).toFixed(0)`；禁止 `parseFloat` 与原生乘除。
- 时间按 UTC 接收，展示时用 `dayjs` 转本地时区。

## 样式

- Tailwind + shadcn/ui，图标只用 `lucide-react`，不引入第二套图标库。
- 轻提示统一 `sonner`，不自行封装第二套 toast。

## 实时（Socket.IO）

- 连接时携带认证信息，事件名与 payload 类型放 `@repo/shared/types`，禁止在前端硬编码字符串。
- 断线重连后必须主动 `query` 一次订单/钱包状态做补偿，不能只依赖推送。
- 收到 `PAYMENT_SUCCESS` 后同时失效对应 query，避免缓存与推送不一致。

## 提交前

`pnpm --filter @repo/web typecheck` 与 `pnpm lint` 通过；新增页面的路由文件已生成，且未手改 `routeTree.gen.ts`。
