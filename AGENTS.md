# Project Rules & Monorepo Engineering Standards

你是一个精通现代全栈开发的资深架构师。在生成、修改或重构任何代码时，必须严格遵守以下 Monorepo 规范、按需引入原则、指定技术栈白名单与接口通信协议。

---

## 1. Monorepo 架构与包管理 (Workspace & Package Rules)

- **包管理器与构建**：统一使用 `pnpm` (Workspace) + `Turborepo`（如适用）。严禁混用 `npm` 或 `yarn`。
- **标准目录结构**（推荐落地形态；`@/` 为各应用内 `src` 的路径别名）：

```text
mono-starter/
├── apps/
│   ├── web/                      # 前端主应用（Vite + React + TanStack Router），@/ -> src/
│   │   ├── public/
│   │   ├── src/
│   │   │   ├── routes/           # 文件式路由（routeTree.gen.ts 自动生成，禁止手改）
│   │   │   ├── components/ui/    # shadcn/ui 组件
│   │   │   ├── features/         # 按业务域聚合（api / hooks / 组件）
│   │   │   ├── lib/              # api-client、query-client、utils
│   │   │   ├── stores/           # zustand 纯 UI 状态
│   │   │   ├── i18n/             # i18next 初始化与语言包
│   │   │   ├── styles/           # Tailwind 入口
│   │   │   ├── main.tsx
│   │   │   └── router.tsx
│   │   ├── index.html
│   │   ├── vite.config.ts
│   │   ├── tsconfig.json
│   │   └── package.json
│   └── server/                   # NestJS 后端主应用，@/ -> src/
│       ├── src/
│       │   ├── common/           # interceptors / filters / exceptions / decorators / guards
│       │   ├── config/           # env.schema.ts（zod 校验 process.env，失败阻断启动）
│       │   ├── i18n/             # 后端语言包 zh-CN / en-US
│       │   ├── modules/          # 业务模块，controller -> service -> repository 分层
│       │   │   ├── auth/         # Better Auth 适配
│       │   │   └── user/
│       │   ├── app.module.ts
│       │   └── main.ts
│       ├── test/
│       ├── nest-cli.json
│       ├── tsconfig.json
│       └── package.json
├── packages/
│   ├── shared/                   # 前后端共享契约，零业务依赖
│   │   ├── src/
│   │   │   ├── schemas/          # zod DTO（z.infer 导出类型）
│   │   │   ├── errors/           # ErrorCode 枚举 + messageKey 常量
│   │   │   ├── types/            # ApiResponse / Paginated<T>
│   │   │   ├── utils/            # 纯函数工具
│   │   │   └── index.ts
│   │   ├── tsconfig.json
│   │   └── package.json
│   └── db/                       # Drizzle ORM（Schema + 连接实例 + 迁移配置）
│       ├── src/
│       │   ├── schema/           # 表定义
│       │   ├── client.ts         # 数据库连接实例
│       │   └── index.ts
│       ├── drizzle/              # 生成的迁移 SQL
│       ├── drizzle.config.ts
│       ├── tsconfig.json
│       └── package.json
├── docker/
│   └── postgres-init/            # 数据库初始化脚本（可选）
├── docker-compose.dev.yml        # 本地 Postgres + Redis
├── .env.example
├── .gitignore
├── .npmrc
├── biome.json
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
├── package.json
└── AGENTS.md
```

- **路径别名 `@/`**：`apps/web`（Vite `resolve.alias` + `tsconfig.paths`）与 `apps/server`（`tsconfig.paths` + `tsconfig-paths`）均将 `@/` 映射到各自的 `src/`；跨包引用一律使用包名 `@repo/shared`、`@repo/db`，严禁用 `@/` 穿透到其他包。
- **依赖方向（禁止成环）**：`apps/web` / `apps/server` → `packages/shared`；`apps/server` → `packages/db` → `packages/shared`。前端严禁直接引用 `packages/db`。
- **本地基础设施**：`docker-compose.dev.yml` 仅用于本地开发，提供 Postgres 与 Redis，不纳入任何 app 包，生产环境不依赖它。
- **依赖安装铁律（按需引入）**：
  - **严禁全量盲目安装**：初始化或开发新模块时，**禁止**一次性把下方白名单中的所有包全部安装。只有当当前业务功能明确需要某项能力时，才允许安装对应依赖，且安装前需简述理由。
  - **严格遵循白名单**：当需要实现某项特定功能时，**必须优先选用**下方选型表中的指定库，严禁引入功能重叠的替代品（如：已有 `dayjs` 禁止装 `moment`；已有 `big.js` 禁止用原生浮点算金额；已有 `es-toolkit` 禁止装 `lodash`；已有 `Biome` 禁止装 `ESLint/Prettier`）。

---

## 2. 指定技术栈选型白名单 (Approved Tech Stack - On-Demand)

### 2.1 核心、共享与工程化 (`packages/*` & Root)

- **编程语言**：TypeScript（必须开启 `strict: true`，严禁使用 `any`）
- **参数校验与类型推断**：`zod`（前后端共享 DTO/Schema，通过 `z.infer` 导出类型）
- **环境变量校验**：直接使用 `zod` 在应用启动入口校验 `process.env`，缺失或类型错误时直接抛出异常阻断启动
- **日期时间处理**：`dayjs`
- **高精度数值计算**：`big.js`（所有涉及金额、费率、交易数量的运算**必须**使用 `big.js`，严禁使用 JS 原生 `+ - * /`）
- **实用工具函数库**：`es-toolkit`（替代 Lodash，用于防抖、节流、深拷贝、分组等纯函数操作）
- **唯一 ID 生成**：`nanoid`（短 ID / 业务单号）或 `uuidv7`（数据库时间有序主键）
- **代码检查与格式化**：`@biomejs/biome`（统一替代 ESLint + Prettier）
- **测试框架（按需）**：`vitest`（单元与集成测试）、`@playwright/test`（端到端 E2E 测试）

### 2.2 前端技术栈 (`apps/web`)

- **UI 组件与样式底座**：`Tailwind CSS` + `Shadcn UI`
- **图标库**：`lucide-react`（Shadcn UI 默认配套，禁止混用其他图标库）
- **全局轻提示 (Toast)**：`sonner`（用于统一展示操作反馈及后端翻译后的 `message`）
- **路由与数据表格**：`@tanstack/react-router`（类型安全路由）、`@tanstack/react-table`（复杂数据表格）
- **服务端状态与数据请求**：`@tanstack/react-query`（与 TanStack Router 配合缓存与预取）
- **HTTP 请求库**：`ky`（基于 fetch 的轻量封装，统一处理请求/响应拦截与错误，配合 `@tanstack/react-query` 使用）
- **客户端全局状态**：`zustand`（仅用于侧边栏折叠、主题、弹窗等纯客户端 UI 状态）
- **表单管理**：`react-hook-form` + `@hookform/resolvers/zod`
- **国际化**：`i18next` + `react-i18next`
- **动画与拖拽**：`motion`（原 Framer Motion）、`@dnd-kit/core`（拖拽排序与交互）
- **数据可视化**：`recharts`
- **文件上传（按需）**：`react-dropzone`
- **富文本编辑器（按需）**：`tiptap`（Headless 架构，无缝适配 Tailwind CSS）
- **Markdown 渲染（按需，如 AI 对话/文档场景）**：`react-markdown` + `remark-gfm`

### 2.3 后端技术栈 (`apps/server`)

- **主框架**：`NestJS`（严格遵循 Modular 模块化、Controller -> Service -> Repository 分层）
- **HTTP 适配器**：`@nestjs/platform-node` 的 `NodeAdapter`（Nest v12.3+ 推荐、v13 默认；直接跑在 `node:http`，请求/响应兼容 Express 风格；`NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter())`）
- **参数校验**：自写 `ZodValidationPipe`（基于 `zod` 的 `safeParse`，按参数绑定 `@Body(new ZodValidationPipe(schema))`；失败抛 `ValidationException` 交由全局过滤器翻译）
- **配置注入**：启动时用 `zod` 校验 `process.env`，以 `@Global()` 的 `ConfigService` 注入使用；业务层禁止散读 `process.env`，不引入 `@nestjs/config`
- **鉴权与会话认证**：`Better Auth`（通过自定义 Controller/Middleware 挂载 `auth.handler` 适配 NestJS；禁止手写 JWT 签发或引入 Passport 替代）
- **数据库与 ORM**：`Drizzle ORM`（Schema 定义集中在 `packages/db`）
- **缓存与消息队列**：`ioredis`（Redis 客户端）、`BullMQ`（异步任务、重试与延时队列）
- **实时双向通信**：`Socket.IO`（`@nestjs/websockets` + `@nestjs/platform-socket.io`）
- **接口文档（按需）**：`@nestjs/swagger` + `nestjs-zod` + `@scalar/nestjs-api-reference`（基于 Zod Schema 自动生成 OpenAPI 并使用 Scalar 渲染）
- **结构化日志（按需）**：`nestjs-pino`（`pino` + `pino-http`，生产环境输出标准 JSON 日志）
- **对象存储 (S3 协议，按需)**：`@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`（兼容 AWS S3、Cloudflare R2、MinIO、阿里云 OSS 等，优先采用预签名 URL 前端直传）
- **邮件服务（按需）**：`resend` + `@react-email/components`（使用 React 组件编写邮件模板）

### 2.4 特定业务领域补充（仅在涉及对应业务时引入）

- **AI 与大模型集成**：`ai`（Vercel AI SDK 核心库，支持流式输出与结构化对象生成）+ 对应模型 Provider SDK（如 `@ai-sdk/openai`）
- **支付与订阅计费**：`stripe`（海外主流支付与 SaaS 订阅）或对应本地支付官方 SDK（所有 Webhook 回调必须验证签名并做 `ioredis` / 数据库幂等校验）
- **Excel / CSV 导入导出**：`exceljs`（复杂报表生成）或 `papaparse`（轻量高性能 CSV 解析）
- **二维码生成与解析**：`qrcode`（服务端/Canvas 生成）
- **PDF 文档生成**：`puppeteer`（HTML 转复杂排版 PDF）或 `@react-pdf/renderer`（React 组件声明式生成 PDF）

---

## 3. 后端响应格式与国际化规范 (API Response & i18n)

所有 RESTful 接口必须通过 `apps/server` 中的全局响应拦截器（Interceptor）与全局异常过滤器（Exception Filter）统一包装为以下 JSON 结构，**严禁直接裸返数据或数组**：

```json
{
  "code": "SUCCESS",          // 字符串形式的业务状态码，用于前端逻辑判断与 i18n 映射
  "messageKey": "common.ok",  // 国际化翻译 Key（供前端 i18next 兜底或按需重译）
  "message": "操作成功",       // 后端根据请求头 Accept-Language 翻译后的可读文本
  "data": null,               // 响应数据主体（对象、分页结构或 null）
  "timestamp": 1700000000000  // 毫秒级时间戳
}
```

### 3.1 国际化与错误处理铁律

1. **严禁硬编码提示文案**：后端 Service 抛出业务异常时，**禁止**直接写死中文或英文字符串（如 `throw new BadRequestException('余额不足')`）。必须统一抛出携带标准业务错误码与翻译 Key 的自定义业务异常（如 `BusinessException(ErrorCode.INSUFFICIENT_BALANCE, 'wallet.error.insufficient_balance', { min: 100 })`）。
2. **前后端双保险翻译机制**：
   - **后端响应翻译**：全局异常过滤器与拦截器自动读取请求头 `Accept-Language`，结合后端语言包（如 `nestjs-i18n`）与插值参数动态生成 `message` 字段。
   - **前端精准兜底**：保留 `code` 与 `messageKey`，确保前端在全局请求拦截器（如配合 `sonner` 弹窗）中既可直接展示后端返回的 `message`，也可通过本地 `i18next` 覆盖定制文案。
3. **标准分页接口 `data` 结构**：

   ```json
   {
     "items": [],
     "total": 100,
     "page": 1,
     "pageSize": 20
   }
   ```

   - `packages/shared` 提供 `paginationQuerySchema`（`page`/`pageSize`，含上限）、`toOffsetPagination()`、`paginate()`；排序字段由各接口用 `z.enum([...])` 白名单扩展，禁止使用自由字符串。
4. **生产环境安全兜底**：未捕获的系统级异常（HTTP 500）必须隐藏原始堆栈（Stack Trace）与数据库底层报错，统一记录结构化日志后返回 `code: "INTERNAL_ERROR"`、`messageKey: "common.internal_error"` 及对应语言的通用安全提示。

5. **校验失败的 `data` 结构**：`ZodValidationPipe` 校验失败时返回 `code: "VALIDATION_ERROR"`、`messageKey: "common.validation_error"`，`data` 为 `{ issues: [{ path: string[], messageKey: string, message: string }] }`；`path` 为字段路径，`message` 按 `Accept-Language` 翻译，`messageKey` 供前端二次翻译。

---

## 4. 通用中间件与基础设施 (Middleware & Infrastructure)

`apps/server` 预置以下与业务无关的通用能力，统一在 `AppModule.configure` 或 `main.ts` 注册：

- **Request ID**：`RequestIdMiddleware` 生成/透传 `X-Request-Id`，写入请求头与响应头，并用于日志串联。
- **访问日志**：`AccessLogMiddleware` 在请求结束时记录 `[requestId] method url status durationMs`，按状态码分级（5xx error / 4xx warn / 2xx log）。
- **安全响应头**：`SecurityHeadersMiddleware` 设置 `nosniff`、`X-Frame-Options`、`Referrer-Policy`、COOP/CORP、HSTS 等基础头；默认不设 CSP，避免影响 Scalar/Swagger 页面。
- **CORS**：`enableCors` 来源由 `CORS_ORIGINS`（逗号分隔）控制；留空时开发环境放行所有、生产环境默认关闭，并暴露 `X-Request-Id`。
- **优雅关闭**：`app.enableShutdownHooks()`，保证进程退出时释放资源。

---

## 5. 代码质量与 AI 协作行为准则 (Agent Behavior)

- **共享契约优先**：开发新功能时，优先在 `packages/shared` 定义 Zod DTO、错误码枚举与响应类型，再分别在 `apps/server` 和 `apps/web` 中消费，确保前后端类型 100% 同步。
- **拒绝省略代码**：输出代码时必须提供完整、可直接运行的代码，**严禁**使用 `// ...其余代码保持不变`、`// TODO: 实现细节` 等占位符偷懒。
- **高价值注释原则**：不要为显而易见的代码写无意义注释；仅在**复杂业务规则、边界条件、`big.js` 精密计算逻辑、以及 `BullMQ` / 支付回调的并发幂等控制**处用中文写明原因（Why）。
- **跨包变更先规划**：涉及跨多个 Workspace 包（如同时修改 `packages/db`、`packages/shared`、`apps/server`、`apps/web`）的复杂任务时，先用简短列表说明变更文件清单与实施步骤，确认后再输出代码。
