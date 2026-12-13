# TokenLedger Phase 1 基础设施实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: 使用 executing-plans 逐任务实现本计划。步骤用 `- [ ]` 跟踪。

**Goal:** 补齐 Phase 1 剩余基础设施，让 `apps/server`、`packages/db`、`packages/shared`、`apps/web` 四个包可安装、可构建、可启动，并接入 PostgreSQL/Drizzle、Redis、Better Auth。

**Architecture:** 以 `@repo/shared` 为契约源头，`packages/db` 独占 Drizzle schema 与迁移，`apps/server` 通过 Nest 模块消费 db/redis/auth，`apps/web` 作为纯前端消费共享 DTO。i18n 保留现有自研 `common/i18n`，不引入 `nestjs-i18n`。

**Tech Stack:** pnpm 12.29.0 Workspace + Turborepo 2.11.14；NestJS 12.6.3（NodeAdapter）；Drizzle ORM 1.0.0-rc.6 + drizzle-kit 1.0.0-rc.6；PostgreSQL 19；ioredis 6.1.1；Better Auth 1.7.30；React 19.3.1 + Vite 8.4.2 + TanStack Router 1.171.0 + Tailwind 4.3.5。

**Spec:** `PROJECT_SPEC.md`（Phase 1、第 3 节数据模型、第 4 节不变量）；版本基线见其第 7 节。

## Global Constraints

- Node `>=22.12`；`packageManager: pnpm@12.29.0`。
- 固定版本：TypeScript `6.0.3`、`@nestjs/*` `12.6.3`、`rxjs 7.8.2`、`reflect-metadata 0.2.2`、`zod 4.6.7`、`drizzle-orm`/`drizzle-kit` `1.0.0-rc.6`、`pg 8.23.1`、`ioredis 6.1.1`、`better-auth 1.7.30`、React `19.3.1`、Vite `8.4.2`。
- 依赖必须写精确版本；`drizzle` 系列禁止 `^` 与 `latest`。
- 只允许 Biome，不引入 ESLint/Prettier；TypeScript `strict: true`，禁止 `any`。
- 金额一律「分」整数 + `big.js`；时间存 UTC。
- 所有 HTTP 响应走全局信封；业务错误用 `BusinessException(ErrorCode, messageKey, params)`。
- 业务层只通过 `ConfigService` 读配置，不引入 `@nestjs/config`。
- **i18n 决策**：保留自研 `apps/server/src/common/i18n/`，不安装 `nestjs-i18n`。
- **Schema 决策**：`orders.product_id` 用 `uuid` 外键（spec 3.2 的 `INT` 与 3.1 的 UUID 主键冲突，以 UUID 为准）。
- 每个任务结束单独提交，提交信息用 Conventional Commits，scope 取包名。

## Review Focus

1. `DATABASE_URL` / `REDIS_URL` 缺失时进程必须带可读错误退出，而不是启动后运行期才失败 → Task 4、Task 8 验证。
2. Better Auth 在全局前缀 `/api` 下必须可访问（`/api/auth/*`），且请求体不被 Nest 默认 JSON 解析截断 → Task 5 用真实注册请求验证。
3. `drizzle-kit migrate` 在空库与已迁移库上都必须可重复执行 → Task 3 连续跑两次。
4. `wallet_transactions` 的 `UNIQUE(user_id, type, ref_no)` 必须在数据库层真实拦截重复入账 → Task 3 唯一约束用例。
5. Web 深链刷新（如 `/orders/123`）必须返回 SPA 入口而非 404 → Task 6 dev server 检查。

---

### Task 1: 根工具链

**Files:**

- Modify: `package.json`
- Modify: `pnpm-lock.yaml`（由安装生成）

**Interfaces:**

- Consumes: 无
- Produces: 根级 `tsc`、`turbo`、`biome` 可执行，供后续所有任务使用

- [ ] **Step 1: 安装根依赖**

```bash
pnpm add -Dw typescript@6.0.3 turbo@2.11.14 @biomejs/biome@2.6.11 @types/node@26.6.12
```

- [ ] **Step 2: 验证版本**

```bash
pnpm exec tsc --version   # 期望 Version 6.0.3
pnpm exec turbo --version # 期望 2.11.14
pnpm exec biome --version # 期望 2.6.11
```

- [ ] **Step 3: 跑一次格式与检查**

```bash
pnpm lint
```

期望通过；若报告已有文件格式问题，执行 `pnpm format` 后复查 `pnpm lint`。

- [ ] **Step 4: 提交**

```bash
git add package.json pnpm-lock.yaml
git commit -m "chore(root): 安装并锁定根工具链版本"
```

---

### Task 2: 补齐 server 运行依赖与 `.env` 加载

**Files:**

- Modify: `apps/server/package.json`
- Create: `apps/server/src/config/load-env.ts`
- Modify: `apps/server/src/main.ts`

**Interfaces:**

- Consumes: `@repo/shared`（workspace 依赖）、`ConfigService`（已存在）
- Produces: `apps/server` 可编译、可启动；`GET /api/health` 返回标准信封

- [ ] **Step 1: 安装依赖并声明 workspace 依赖**

```bash
pnpm --filter @repo/server add @nestjs/core@12.6.3 @nestjs/common@12.6.3 @nestjs/platform-node@12.6.3 reflect-metadata@0.2.2 rxjs@7.8.2 zod@4.6.7
pnpm --filter @repo/server add -D @nestjs/cli@12.0.15 @nestjs/schematics@12.0.17 typescript@6.0.3 @types/node@26.6.12 vitest@5.1.2
```

手动在 `apps/server/package.json` 的 `dependencies` 增加 `"@repo/shared": "workspace:*"`，然后 `pnpm install` 建立 workspace 链接。

- [ ] **Step 2: 新增 `.env` 加载器**

`apps/server/src/config/load-env.ts`：定位仓库根目录 `.env`（从 `__dirname` 上溯 4 层，`src/config` 与 `dist/config` 层级一致），存在则 `process.loadEnvFile(path)`，不存在静默跳过。

- [ ] **Step 3: 在 `main.ts` 首位引入加载器**

静态 import 顺序必须是：`reflect-metadata` → `./config/load-env` → `./app.module`，保证 `env.ts` 校验前已完成加载。

- [ ] **Step 4: 验证构建与启动**

```bash
pnpm --filter @repo/server build
node apps/server/dist/main.js &  # 另开命令窗口也可
curl -s http://localhost:3000/api/health
```

期望：`{"code":"SUCCESS","messageKey":"common.ok","message":"操作成功","data":{"status":"ok"},"timestamp":...}`。
停止进程后执行 `pnpm --filter @repo/server typecheck`，期望 0 错误。

- [ ] **Step 5: 提交**

```bash
git add apps/server/package.json apps/server/src/config/load-env.ts apps/server/src/main.ts pnpm-lock.yaml
git commit -m "chore(server): 补齐运行依赖并支持加载根目录 env"
```

---

### Task 3: `packages/db`（Drizzle schema、迁移、连接实例）

**Files:**

- Create: `packages/db/package.json`
- Create: `packages/db/tsconfig.json`
- Create: `packages/db/drizzle.config.ts`
- Create: `packages/db/src/schema/{enums,users,products,orders,payment-records,refund-records,wallets,wallet-transactions,index}.ts`
- Create: `packages/db/src/client.ts`
- Create: `packages/db/src/index.ts`
- Create: `packages/db/vitest.config.ts`
- Create: `packages/db/test/setup.ts`
- Create: `packages/db/test/schema.test.ts`
- Create: `packages/db/drizzle/`（生成的迁移 SQL）
- Modify: `.env.example`

**Interfaces:**

- Consumes: 根 `.env` 的 `DATABASE_URL`
- Produces:
  - `db: NodePgDatabase<typeof schema>`（来自 `packages/db/src/client.ts`）
  - `schema`（聚合导出）、`Database` 类型
  - 表导出：`users`、`products`、`orders`、`paymentRecords`、`refundRecords`、`wallets`、`walletTransactions`
  - 枚举导出：`productTypeEnum`、`orderStatusEnum`、`paymentChannelEnum`、`paymentStatusEnum`、`refundStatusEnum`、`walletTransactionTypeEnum`
  - `users` 表按 Better Auth 约定建：`id: text` 主键、`name`、`email`（唯一）、`emailVerified: boolean`、`image`、`createdAt`、`updatedAt`

- [ ] **Step 1: 建包与依赖**

`package.json` 定义 `name: "@repo/db"`、`main/types: ./dist/index.js|.d.ts`，scripts：`build: tsc -p tsconfig.json`、`typecheck`、`test: vitest run`、`db:generate: drizzle-kit generate`、`db:migrate: drizzle-kit migrate`。同时建 `vitest.config.ts`（`setupFiles: ['./test/setup.ts']`）与 `test/setup.ts`（`process.loadEnvFile('../../.env')`）。然后：

```bash
pnpm --filter @repo/db add drizzle-orm@1.0.0-rc.6 pg@8.23.1
pnpm --filter @repo/db add -D drizzle-kit@1.0.0-rc.6 @types/pg@8.23.1 typescript@6.0.3 vitest@5.1.2
```

- [ ] **Step 2: 定义 schema**

按 spec 第 3 节建 6 张表：`uuid` 主键用 `uuidv7()` 生成（应用层生成后写入，schema 用 `uuid().primaryKey()`）；金额 `bigint({ mode: 'number' })`；时间 `timestamp({ withTimezone: true }).notNull().defaultNow()`；`wallet_transactions` 加 `uniqueIndex('wallet_tx_user_type_ref_uq').on(userId, type, refNo)`；`orders.order_no`、`payment_records.out_trade_no`、`payment_records.trade_no`、`refund_records.refund_no` 全部 `unique()`。

- [ ] **Step 3: 配置 `drizzle.config.ts`**

`drizzle.config.ts` 首行调用 `process.loadEnvFile()` 读取根 `.env`，`schema: './src/schema/index.ts'`，`out: './drizzle'`，`dialect: 'postgresql'`，`dbCredentials.url: process.env.DATABASE_URL`。

- [ ] **Step 4: 写失败测试（唯一约束 + 默认值）**

`packages/db/test/schema.test.ts`：

- 用本任务的 `users` 表插入一条 `id: 'test-user'` 记录（Task 5 只补充 session/account/verification，不会重建 users）。
- 断言 `wallets` 插入后 `balance === 0`。
- 连续插入两条相同 `(user_id, 'RECHARGE', ref_no)` 的 `wallet_transactions`，第二次 `await expect(...).rejects.toThrow()`。

运行：`pnpm --filter @repo/db test`，期望因 `db` 未实现而失败。

- [ ] **Step 5: 实现 `client.ts` 与迁移**

`src/client.ts`：`drizzle(new Pool({ connectionString: env.DATABASE_URL }), { schema })`；`src/index.ts` 导出 `db`、`schema`、类型。

```bash
docker compose -f docker-compose.dev.yml up -d
pnpm --filter @repo/db db:generate
pnpm --filter @repo/db db:migrate
pnpm --filter @repo/db db:migrate   # 第二次应输出 no changes / 直接成功
```

- [ ] **Step 6: 跑测试直到通过**

```bash
pnpm --filter @repo/db test
```

期望：唯一约束用例 PASS，其余断言 PASS。

- [ ] **Step 7: 同步 `.env.example`**

确认 `DATABASE_URL` 存在；追加注释「Phase 1 起为必填」。

- [ ] **Step 8: 提交**

```bash
git add packages/db .env.example pnpm-lock.yaml pnpm-workspace.yaml
git commit -m "feat(db): 初始化 Drizzle schema、迁移与连接实例"
```

---

### Task 4: Redis 模块与必填校验

**Files:**

- Create: `apps/server/src/modules/redis/redis.module.ts`
- Create: `apps/server/src/modules/redis/redis.service.ts`
- Create: `apps/server/vitest.config.ts`
- Create: `apps/server/test/setup.ts`
- Create: `apps/server/test/redis.service.spec.ts`
- Modify: `apps/server/src/config/env.ts`（`REDIS_URL` 改为必填）
- Modify: `apps/server/src/app.module.ts`（导入 `RedisModule`）
- Modify: `.env.example`

**Interfaces:**

- Consumes: `ConfigService.get('REDIS_URL')`
- Produces: `RedisService.getClient(): Redis`、`RedisService.ping(): Promise<string>`

- [ ] **Step 1: 安装依赖**

```bash
pnpm --filter @repo/server add ioredis@6.1.1
```

- [ ] **Step 2: 写失败测试**

`apps/server/test/redis.service.spec.ts`：`new RedisService(new ConfigService())`，`await expect(service.ping()).resolves.toBe('PONG')`，结束后 `await service.onModuleDestroy()`。
`vitest.config.ts` 设 `setupFiles: ['./test/setup.ts']`，`test/setup.ts` 调 `process.loadEnvFile('../../.env')`（保证 `REDIS_URL` 在校验前就绪）。
运行 `pnpm --filter @repo/server exec vitest run test/redis.service.spec.ts`，期望因模块不存在失败。

- [ ] **Step 3: 实现模块与服务**

`RedisService` 用 `new Redis(url, { maxRetriesPerRequest: null })`，注册 `error` 事件日志；`ping()` 返回 `PING` 结果；`onModuleDestroy()` 调用 `quit()`。`RedisModule` 标 `@Global()` 并导出服务。

- [ ] **Step 4: `REDIS_URL` 改为必填**

`env.ts` 中删除 `.optional()`；`.env.example` 保留示例值并注明必填。

- [ ] **Step 5: 跑测试**

```bash
docker compose -f docker-compose.dev.yml up -d
pnpm --filter @repo/server exec vitest run test/redis.service.spec.ts
```

期望 PASS。

- [ ] **Step 6: 提交**

```bash
git add apps/server/src/modules/redis apps/server/test apps/server/src/config/env.ts apps/server/src/app.module.ts .env.example pnpm-lock.yaml
git commit -m "feat(server): 接入 Redis 并将 REDIS_URL 改为必填"
```

---

### Task 5: Better Auth 接入（users 表、handler 挂载、body 处理）

**Files:**

- Create: `apps/server/src/modules/auth/auth.ts`
- Create: `packages/db/src/schema/auth.ts`（由 Better Auth CLI 生成后移入）
- Create: `apps/server/src/common/middleware/json-body.middleware.ts`
- Modify: `apps/server/src/main.ts`（`bodyParser: false`、挂载 `/api/auth`、注册 JSON 中间件）
- Modify: `apps/server/src/config/env.ts`（新增必填 `BETTER_AUTH_SECRET`、`BETTER_AUTH_URL`）
- Modify: `packages/db/src/schema/index.ts`
- Modify: `.env.example`

**Interfaces:**

- Consumes: `db`、`schema`（Task 3）、`ConfigService`
- Produces: `auth`（`betterAuth` 实例，`src/modules/auth/auth.ts` 导出）；`POST /api/auth/sign-up/email` 等 Better Auth 原生路由可用

- [ ] **Step 1: 安装 Better Auth**

```bash
pnpm --filter @repo/server add better-auth@1.7.30
```

- [ ] **Step 2: 编写 `auth.ts`**

`betterAuth({ database: drizzleAdapter(db, { provider: 'pg', schema }), emailAndPassword: { enabled: true }, secret, baseURL, trustedOrigins })`，值全部来自 `ConfigService`。

- [ ] **Step 3: 生成 auth 表并迁移**

```bash
pnpm --filter @repo/server exec npx @better-auth/cli@1.7.30 generate --config src/modules/auth/auth.ts --output ../db/src/schema/auth.ts
pnpm --filter @repo/db db:generate
pnpm --filter @repo/db db:migrate
```

`users` 表已在 Task 3 按 Better Auth 字段定义，CLI 生成结果里若重复声明 `user` 表，保留 Task 3 的 `users` 导出，只把 `session` / `account` / `verification` 三表并入 `schema/auth.ts` 并从 `schema/index.ts` 导出；若 CLI 输出的 `user` 表字段与现有定义不一致，以 CLI 为准并重新生成迁移。`BETTER_AUTH_SECRET` 至少 32 字符。

- [ ] **Step 4: 关闭默认 body parser 并挂载 handler**

`main.ts`：`NestFactory.create(AppModule, new NodeAdapter(), { bodyParser: false })`；`app.use('/api/auth', toNodeHandler(auth))`；随后 `app.use(jsonBodyMiddleware)` 负责其余路径的 `application/json` 解析（限制 1MB，非法 JSON 抛 `BadRequestException`）。

- [ ] **Step 5: 集成验证**

```bash
node apps/server/dist/main.js &
curl -s -X POST http://localhost:3000/api/auth/sign-up/email \
  -H 'content-type: application/json' \
  -d '{"email":"p1@test.local","password":"Passw0rd!123","name":"P1"}'
curl -s http://localhost:3000/api/health
```

期望：注册返回 200 且含用户信息；健康检查仍返回 `SUCCESS` 信封（证明中间件未破坏其他路由）；重复注册返回非 200。

- [ ] **Step 6: 提交**

```bash
git add apps/server/src/modules/auth apps/server/src/common/middleware/json-body.middleware.ts apps/server/src/main.ts apps/server/src/config/env.ts packages/db .env.example pnpm-lock.yaml
git commit -m "feat(auth): 接入 Better Auth 并挂载 /api/auth 路由"
```

---

### Task 6: `apps/web` 脚手架

**Files:**

- Create: `apps/web/package.json`
- Create: `apps/web/index.html`
- Create: `apps/web/vite.config.ts`
- Create: `apps/web/tsconfig.json`
- Create: `apps/web/src/main.tsx`
- Create: `apps/web/src/router.tsx`
- Create: `apps/web/src/routes/__root.tsx`
- Create: `apps/web/src/routes/index.tsx`
- Create: `apps/web/src/styles/index.css`

**Interfaces:**

- Consumes: 无（独立包）
- Produces: `@repo/web` 可 `dev`/`build`；`@/` 指向 `src/`；路由树由插件生成

- [ ] **Step 1: 手写脚手架（不用 create-vite，避免带入 ESLint）**

依赖：`react@19.3.1`、`react-dom@19.3.1`、`@tanstack/react-router@1.171.0`、`tailwindcss@4.3.5`、`lucide-react@1.91.0`；dev：`vite@8.4.2`、`@vitejs/plugin-react@6.3.1`、`@tanstack/router-plugin@1.170.1`、`@tailwindcss/vite@4.3.5`、`typescript@6.0.3`、`@types/react@19.3.3`、`@types/react-dom@19.3.0`、`@types/node@26.6.12`。scripts：`dev: vite`、`build: tsc -b && vite build`、`typecheck: tsc --noEmit`、`lint: biome check src`。

- [ ] **Step 2: 配置**

`vite.config.ts`：注册 `tanstackRouter({ target: 'react', autoCodeSplitting: true })`、`tailwindcss()`、`react()`，`resolve.alias['@'] = /src`，dev 端口 `5173`。`tsconfig.json` 配 `paths: { "@/*": ["./src/*"] }`、`strict: true`，不引用 ESLint 配置。

- [ ] **Step 3: 页面与样式**

`src/styles/index.css` 首行 `@import "tailwindcss";`；`__root.tsx` 用 `createRootRouteWithContext` 渲染 `<Outlet/>`；`index.tsx` 放一个 Phase 1 占位页。

- [ ] **Step 4: 验证构建与深链**

```bash
pnpm install
pnpm turbo run build --filter=@repo/web   # 先构建 @repo/shared 再构建 web
pnpm --filter @repo/web dev &
curl -s http://localhost:5173/orders/123 | head -5   # 期望返回 index.html 而非 404
```

- [ ] **Step 5: 提交**

```bash
git add apps/web pnpm-lock.yaml pnpm-workspace.yaml
git commit -m "feat(web): 初始化 Vite React 路由与 Tailwind 脚手架"
```

---

### Task 7: Web 请求层、i18n 与 Query 基础设施

**Files:**

- Create: `apps/web/src/lib/api-client.ts`
- Create: `apps/web/src/lib/query-client.ts`
- Create: `apps/web/src/lib/api-error.ts`
- Create: `apps/web/src/i18n/index.ts`
- Create: `apps/web/src/i18n/locales/zh-CN.ts`
- Create: `apps/web/src/i18n/locales/en-US.ts`
- Create: `apps/web/test/api-client.test.ts`
- Modify: `apps/web/src/router.tsx`（注入 `queryClient` 到 router context）
- Modify: `apps/web/src/routes/__root.tsx`（挂载 `Toaster`）

**Interfaces:**

- Consumes: `ApiResponse<T>`、`ErrorCode`、`MessageKey`（`@repo/shared`）
- Produces: `unwrapEnvelope<T>(body: ApiResponse<T>): T`；`api`（ky 实例）；`ApiError`（含 `code`/`messageKey`/`status`）；`queryClient`；`i18n`

- [ ] **Step 1: 安装依赖**

```bash
pnpm --filter @repo/web add ky@2.3.0 @tanstack/react-query@5.108.7 sonner@2.0.8 i18next@27.2.12 react-i18next@18.0.3
pnpm --filter @repo/web add -D vitest@5.1.2
```

手动在 `apps/web/package.json` 增加 `"@repo/shared": "workspace:*"`，再 `pnpm install`。

- [ ] **Step 2: 写失败测试**

`apps/web/test/api-client.test.ts`：

- `unwrapEnvelope({ code: 'SUCCESS', ..., data: { ok: true } })` 返回 `{ ok: true }`。
- `unwrapEnvelope({ code: 'INSUFFICIENT_BALANCE', messageKey: 'wallet.error.insufficient_balance', ... })` 抛 `ApiError`，且 `error.messageKey` 等于 `wallet.error.insufficient_balance`。

运行 `pnpm --filter @repo/web exec vitest run`，期望失败。

- [ ] **Step 3: 实现**

`unwrapEnvelope` 比较 `code` 与 `ErrorCode.Success`；失败抛 `ApiError`。`api` 用 `ky.create({ prefixUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000/api', hooks.afterResponse })`，非 2xx 与业务失败统一抛 `ApiError`。`queryClient` 配 `retry: 1`、`staleTime: 30_000`。`i18n` 注册 `zh-CN`/`en-US` 资源并设默认 `zh-CN`。

- [ ] **Step 4: 接入 router 与 Toaster**

`router.tsx` 的 context 注入 `{ queryClient }`；`__root.tsx` 渲染 `<Toaster richColors />`，保证错误可提示。

- [ ] **Step 5: 验证**

```bash
pnpm --filter @repo/web exec vitest run   # PASS
pnpm --filter @repo/web build             # PASS
```

- [ ] **Step 6: 提交**

```bash
git add apps/web pnpm-lock.yaml
git commit -m "feat(web): 增加统一请求层、i18n 与查询缓存基础设施"
```

---

### Task 8: Phase 1 收尾自检

**Files:**

- Modify: `README.md`（当前进度、环境变量表、启动说明）
- Modify: `PROJECT_SPEC.md`（仅在实现方式与第 2 节不一致处补注，如 i18n 保留自研）

**Interfaces:**

- Consumes: 前 7 个任务的全部产出
- Produces: 可复现的 Phase 1 验收结果

- [ ] **Step 1: 全量自检**

```bash
pnpm typecheck
pnpm lint
pnpm build
```

期望全部通过。

- [ ] **Step 2: 冷启动与缺失 env 校验**

```bash
docker compose -f docker-compose.dev.yml up -d
pnpm --filter @repo/server start &
curl -s http://localhost:3000/api/health
env -u DATABASE_URL node apps/server/dist/main.js   # 期望立即退出且报 DATABASE_URL 校验错误
```

- [ ] **Step 3: 更新 README**

补充：Phase 1 已完成项、`apps/web` 启动端口 5173、必填环境变量（`DATABASE_URL`、`REDIS_URL`、`BETTER_AUTH_SECRET`、`BETTER_AUTH_URL`）、迁移命令 `pnpm --filter @repo/db db:generate && db:migrate`。

- [ ] **Step 4: 提交并推送**

```bash
git add README.md PROJECT_SPEC.md
git commit -m "docs(root): 更新 Phase 1 完成状态与本地启动说明"
git push
```
