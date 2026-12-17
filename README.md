# TokenLedger

AI 算力点卡与 SaaS 订阅平台：接入支付宝沙箱完成支付闭环，覆盖复式记账账本、回调幂等、订单超时关单、退款与自动化对账。

工程基座为 TypeScript Monorepo：pnpm Workspace + Turborepo 管理工程，NestJS 提供统一响应封装与国际化错误处理，Drizzle ORM 管理 PostgreSQL 的 schema 与迁移，Better Auth 负责会话认证，Docker Compose 拉起本地 Postgres 与 Redis。

依赖遵循「按需引入」原则：每个包只在实现对应功能时安装所需依赖，版本写死为当时的最新稳定版；技术栈白名单见 [AGENTS.md](./AGENTS.md)。

> 需求、数据模型与分阶段路线见 [PROJECT_SPEC.md](./PROJECT_SPEC.md)，工程规范与选型白名单见 [AGENTS.md](./AGENTS.md)。

---

## 技术栈

| 领域             | 选型                                          |
| ---------------- | --------------------------------------------- |
| 语言             | TypeScript（`strict: true`，禁止 `any`）      |
| 包管理 / 构建    | pnpm Workspace + Turborepo                    |
| 代码检查与格式化 | Biome（统一替代 ESLint + Prettier）           |
| 后端框架         | NestJS + `NodeAdapter`（跑在 `node:http`）    |
| 前端框架         | React + Vite + TanStack Router（`apps/web`）  |
| 参数校验         | zod + 自写 `ZodValidationPipe`                |
| 配置注入         | zod 校验 `process.env` + 全局 `ConfigService` |
| 共享契约         | `@repo/shared`（响应结构、错误码、分页工具）  |
| 数据库 / ORM     | PostgreSQL + Drizzle（`packages/db`）         |
| 缓存 / 认证      | Redis（`ioredis`）+ Better Auth               |
| 支付             | 支付宝沙箱 + `alipay-sdk`（Phase 2 起接入）   |
| 金额计算         | `big.js`（金额一律以「分」为整数存储）        |
| 本地基础设施     | Docker Compose（Postgres 19 + Redis 8）       |

---

## 目录结构

```text
token-ledger/
├── apps/
│   ├── server/                   # NestJS 后端，@/* -> src/*
│   │   └── src/
│   │       ├── common/           # middleware / interceptors / filters / exceptions / pipes / i18n
│   │       ├── config/           # env 校验 + 全局 ConfigModule / ConfigService
│   │       ├── modules/          # auth（Better Auth）、redis
│   │       ├── app.controller.ts # 健康检查 GET /api/health
│   │       ├── app.module.ts
│   │       └── main.ts
│   └── web/                      # React 前端，@/* -> src/*
│       └── src/
│           ├── routes/           # 文件式路由，routeTree.gen.ts 自动生成
│           ├── lib/              # api-client / api-error / query-client
│           ├── i18n/             # i18next 初始化与语言包
│           ├── styles/           # Tailwind 入口
│           ├── main.tsx
│           └── router.tsx
├── packages/
│   ├── db/                       # Drizzle schema、连接实例与迁移
│   └── shared/                   # 前后端共享契约，零业务依赖
│       └── src/
│           ├── errors/           # ErrorCode + MessageKey 常量
│           ├── schemas/          # zod DTO（分页等）
│           ├── types/            # ApiResponse / Paginated / ValidationIssue
│           └── utils/            # toOffsetPagination / paginate
├── docker/
│   └── postgres-init/            # Postgres 首次初始化脚本目录（当前为空占位）
├── docker-compose.dev.yml        # 本地 Postgres + Redis
├── .env.example
├── biome.json
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
└── AGENTS.md                     # 项目规范与选型白名单
```

---

## 环境要求

- Node.js >= 22.12
- pnpm 12.x（Node 26 已不再内置 corepack，用 `npm i -g pnpm@12` 或 `pnpm self-update` 安装）
- Docker / Docker Desktop（本地数据库与缓存）

---

## 快速开始

```bash
# 1. 安装依赖
pnpm install

# 2. 准备环境变量（必填项见下方「环境变量」）
cp .env.example .env

# 3. 启动本地 Postgres + Redis
docker compose -f docker-compose.dev.yml up -d

# 4. 生成并执行数据库迁移（首次启动或 schema 变更后）
pnpm --filter @repo/db db:generate
pnpm --filter @repo/db db:migrate

# 5. 启动开发服务
pnpm dev
```

启动后：

- 后端健康检查：`http://localhost:3000/api/health`
- 前端开发服务器：`http://localhost:5173`（深链刷新由 Vite 回退到 `index.html`，不会 404）

```bash
curl http://localhost:3000/api/health
# {"code":"SUCCESS","messageKey":"common.ok","message":"操作成功","data":{"status":"ok"},"timestamp":...}
```

### 关于依赖安装

各包的依赖已按 Phase 1 实际功能「按需安装」并锁定精确版本，新增依赖时继续遵守这条原则：开发具体模块前再安装，版本必须写死，并遵循 [AGENTS.md](./AGENTS.md) 的技术栈白名单，禁止引入功能重叠的替代品。

---

## 常用脚本

在仓库根目录执行：

| 命令                                 | 说明                              |
| ------------------------------------ | --------------------------------- |
| `pnpm dev`                           | Turborepo 并行启动各应用开发模式  |
| `pnpm build`                         | 按依赖顺序构建所有包              |
| `pnpm typecheck`                     | 全量类型检查                      |
| `pnpm test`                          | 全量测试（db + web）              |
| `pnpm lint`                          | Biome 检查                        |
| `pnpm format`                        | Biome 格式化并写入                |
| `pnpm format:check`                  | Biome 格式检查（不写入，适合 CI） |
| `pnpm --filter @repo/db db:generate` | 按 schema 变更生成迁移 SQL        |
| `pnpm --filter @repo/db db:migrate`  | 执行未应用的迁移                  |
| `pnpm tunnel`                        | 启动 ngrok 隧道暴露本地 3000 端口 |

单包操作示例：`pnpm --filter @repo/server dev`。

---

## 环境变量

启动时由 `apps/server/src/config/env.ts` 用 zod 校验 `process.env`，缺失或类型非法将直接抛错阻断启动。`.env` 放在仓库根目录即可被服务自动加载，模板见 [.env.example](./.env.example)。

| 变量                 | 默认值        | 说明                                                                |
| -------------------- | ------------- | ------------------------------------------------------------------- |
| `NODE_ENV`           | `development` | `development` / `test` / `production`                               |
| `PORT`               | `3000`        | 服务监听端口，接口统一前缀 `/api`                                   |
| `DATABASE_URL`       | -             | **必填**，Postgres 连接串，db 模块与迁移命令依赖                    |
| `REDIS_URL`          | -             | **必填**，Redis 连接串                                              |
| `BETTER_AUTH_SECRET` | -             | **必填**，会话签名密钥，至少 32 字符                                |
| `BETTER_AUTH_URL`    | -             | **必填**，Better Auth 对外地址，如 `http://localhost:3000/api/auth` |
| `CORS_ORIGINS`       | 空            | 逗号分隔的允许来源；留空时开发放行全部、生产默认关闭跨域            |

业务代码通过 `ConfigService` 读取配置，禁止散读 `process.env`。

前端变量写在 `apps/web/.env`（Vite 只暴露 `VITE_` 前缀）：`VITE_API_BASE_URL` 为后端 API 基地址，默认 `http://localhost:3000/api`。

### 支付宝回调内网穿透

本地联调支付宝沙箱需要公网 HTTPS 回调地址：

```bash
# 首次使用配置 ngrok authtoken（在 ngrok Dashboard 获取）
ngrok config add-authtoken <你的token>

# 启动隧道，将本地 3000 暴露为公网地址
pnpm tunnel
```

把输出的 `https://<xxx>.ngrok-free.app` 拼上 `/api/payments/alipay/notify` 写入 `.env` 的 `ALIPAY_NOTIFY_URL`，重启后端服务生效。

---

## 接口响应契约

所有 RESTful 接口经全局 `ResponseInterceptor` / `AllExceptionsFilter` 包装为统一结构：

```json
{
  "code": "SUCCESS",
  "messageKey": "common.ok",
  "message": "操作成功",
  "data": null,
  "timestamp": 1700000000000
}
```

- `code`：字符串业务状态码，见 `packages/shared` 的 `ErrorCode`。
- `messageKey`：i18n Key，前端可据此二次翻译。
- `message`：后端按 `Accept-Language` 翻译后的可读文案（`zh-CN` / `en-US`，默认中文）。
- 分页数据统一为 `{ items, total, page, pageSize }`，可用 `paginate()` 组装、`toOffsetPagination()` 转 SQL offset。
- 业务异常统一抛 `BusinessException(ErrorCode, messageKey, params)`，禁止硬编码提示文案。
- 校验失败返回 `code: "VALIDATION_ERROR"`，`data.issues` 含字段级 `path` / `messageKey` / `message`。
- 500 异常隐藏堆栈，仅返回 `INTERNAL_ERROR` 与通用提示。
- **例外**：`/api/auth/*` 直通 Better Auth 原生响应（成功体与错误体均为库自身格式，不套上述信封），前端在 auth 请求封装里做一次薄适配。

### 通用中间件

按顺序注册：`RequestIdMiddleware` → `SecurityHeadersMiddleware` → `AccessLogMiddleware`。

- **Request ID**：生成/透传 `X-Request-Id`，写入请求与响应头，用于日志串联。
- **访问日志**：请求结束时记录 `[requestId] method url status durationMs`，按状态码分级。
- **安全响应头**：`nosniff`、`X-Frame-Options`、`Referrer-Policy`、HSTS 等，默认不设 CSP。
- **优雅关闭**：`app.enableShutdownHooks()`。

---

## 本地基础设施

`docker-compose.dev.yml` 仅用于本地开发，生产环境不依赖它。

| 服务     | 镜像                 | 端口   | 数据卷          |
| -------- | -------------------- | ------ | --------------- |
| Postgres | `postgres:19-alpine` | `5432` | `postgres-data` |
| Redis    | `redis:8-alpine`     | `6379` | `redis-data`    |

`docker/postgres-init/` 挂载到容器的 `/docker-entrypoint-initdb.d`，放入 `.sql` / `.sh` 文件即可在**首次**初始化数据库时自动执行。

> 修改初始化脚本后需重新初始化才会生效：`docker compose -f docker-compose.dev.yml down -v` 再 `up -d`（`-v` 会删除数据卷）。

---

## 当前进度

Phase 1（基础设施）已完成：

- 根工程化配置（pnpm workspace、Turborepo、Biome、tsconfig.base）
- `@repo/shared` 共享响应契约、错误码、分页 schema 与工具
- `@repo/server` Nest 基座：统一响应拦截器、全局异常过滤器、自研 i18n、env 校验、`ZodValidationPipe`，以及 Request ID / 安全头 / 访问日志中间件、CORS、优雅关闭与健康检查
- `packages/db` Drizzle schema、迁移脚本与连接实例（含认证相关表）
- Redis 单例连接模块，`REDIS_URL` 缺失时启动即失败
- Better Auth 接入：注册 / 登录 / 会话接口挂载在 `/api/auth/*`，请求体由独立中间件处理
- `apps/web` 脚手架：Vite + React + TanStack Router + Tailwind，ky 请求层（统一信封与 `ApiError`）、React Query、i18next 与 sonner

待补充：Phase 2 起按 [PROJECT_SPEC.md](./PROJECT_SPEC.md) 推进（商品目录、下单中心、支付宝沙箱支付，随后是账本、异步任务与对账）。
