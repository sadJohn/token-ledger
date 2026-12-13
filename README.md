# TokenLedger

AI 算力点卡与 SaaS 订阅平台：接入支付宝沙箱完成支付闭环，覆盖复式记账账本、回调幂等、订单超时关单、退款与自动化对账。

工程基座为 TypeScript Monorepo：pnpm Workspace + Turborepo 管理工程，NestJS 提供统一响应封装与国际化错误处理，Drizzle 预留数据库层位置，Docker Compose 拉起本地 Postgres 与 Redis。

模板遵循「按需引入」原则：**不预置任何依赖声明**，所有包由后续开发按实际功能需要安装，并锁定为当时的最新版本。

> 需求、数据模型与分阶段路线见 [PROJECT_SPEC.md](./PROJECT_SPEC.md)，工程规范与选型白名单见 [AGENTS.md](./AGENTS.md)。

---

## 技术栈

| 领域             | 选型                                          |
| ---------------- | --------------------------------------------- |
| 语言             | TypeScript（`strict: true`，禁止 `any`）      |
| 包管理 / 构建    | pnpm Workspace + Turborepo                    |
| 代码检查与格式化 | Biome（统一替代 ESLint + Prettier）           |
| 后端框架         | NestJS + `NodeAdapter`（跑在 `node:http`）    |
| 参数校验         | zod + 自写 `ZodValidationPipe`                |
| 配置注入         | zod 校验 `process.env` + 全局 `ConfigService` |
| 共享契约         | `@repo/shared`（响应结构、错误码、分页工具）  |
| 数据库 / ORM     | PostgreSQL + Drizzle（`packages/db`，待创建） |
| 支付             | 支付宝沙箱 + `alipay-sdk`（Phase 2 起接入）   |
| 金额计算         | `big.js`（金额一律以「分」为整数存储）        |
| 本地基础设施     | Docker Compose（Postgres 19 + Redis 8）       |

---

## 目录结构

```text
mono-starter/
├── apps/
│   └── server/                   # NestJS 后端，@/* -> src/*
│       └── src/
│           ├── common/           # middleware / interceptors / filters / exceptions / pipes / i18n
│           ├── config/           # env 校验 + 全局 ConfigModule / ConfigService
│           ├── app.controller.ts # 健康检查 GET /api/health
│           ├── app.module.ts
│           └── main.ts
├── packages/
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

> `apps/web`、`packages/db` 尚未创建，结构定义见 [AGENTS.md](./AGENTS.md)。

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

# 2. 准备环境变量
cp .env.example .env

# 3. 启动本地 Postgres + Redis
docker compose -f docker-compose.dev.yml up -d

# 4. 启动开发服务
pnpm dev
```

启动后访问健康检查接口：

```bash
curl http://localhost:3000/api/health
# {"code":"SUCCESS","messageKey":"common.ok","message":"操作成功","data":{"status":"ok"},"timestamp":...}
```

### 关于依赖安装

模板的各 `package.json` 中 `dependencies` / `devDependencies` 均为空。开发某个模块前，请按需安装对应依赖，例如接入后端框架时：

```bash
pnpm --filter @repo/server add @nestjs/core @nestjs/common @nestjs/platform-node reflect-metadata zod
```

选型必须遵循 [AGENTS.md](./AGENTS.md) 中的技术栈白名单，禁止引入功能重叠的替代品。

---

## 常用脚本

在仓库根目录执行：

| 命令                | 说明                              |
| ------------------- | --------------------------------- |
| `pnpm dev`          | Turborepo 并行启动各应用开发模式  |
| `pnpm build`        | 按依赖顺序构建所有包              |
| `pnpm typecheck`    | 全量类型检查                      |
| `pnpm lint`         | Biome 检查                        |
| `pnpm format`       | Biome 格式化并写入                |
| `pnpm format:check` | Biome 格式检查（不写入，适合 CI） |

单包操作示例：`pnpm --filter @repo/server dev`。

---

## 环境变量

启动时由 `apps/server/src/config/env.ts` 用 zod 校验，缺失或类型非法将直接抛错阻断启动。

| 变量           | 默认值        | 说明                                                     |
| -------------- | ------------- | -------------------------------------------------------- |
| `NODE_ENV`     | `development` | `development` / `test` / `production`                    |
| `PORT`         | `3000`        | 服务监听端口，接口统一前缀 `/api`                        |
| `DATABASE_URL` | -             | 可选，接入 db 模块后改为必填                             |
| `REDIS_URL`    | -             | 可选，接入 redis 模块后改为必填                          |
| `CORS_ORIGINS` | 空            | 逗号分隔的允许来源；留空时开发放行全部、生产默认关闭跨域 |

业务代码通过 `ConfigService` 读取配置，禁止散读 `process.env`。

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

已完成：

- 根工程化配置（pnpm workspace、Turborepo、Biome、tsconfig.base）
- `@repo/shared` 共享响应契约、错误码、分页 schema 与工具
- `@repo/server` 统一响应拦截器、全局异常过滤器、i18n、env 校验、`ZodValidationPipe`
- Request ID / 安全头 / 访问日志中间件、CORS、优雅关闭、健康检查

待补充：前端应用 `apps/web`、数据库层 `packages/db`（Drizzle）、鉴权（Better Auth）、支付宝支付与对账模块，按 [PROJECT_SPEC.md](./PROJECT_SPEC.md) 的 Phase 1–4 推进。
