# 项目规格说明书：TokenLedger — AI 算力点卡与 SaaS 订阅平台

## 1. 项目概述与目标

构建一个生产级的全栈 Web 应用 **TokenLedger**，模拟 **AI 算力点卡与 SaaS 订阅商城**。本项目旨在通过接入**支付宝沙箱（Alipay Sandbox）**，完整掌握国内支付网关的端到端核心架构。

### 核心学习与工程目标

- **复式记账账本系统（Double-Entry Ledger）**：严格隔离业务订单、支付渠道流水与不可篡改的钱包资金变动明细。
- **高并发与幂等性控制**：防止支付回调并发重复发放积分，防止高并发消耗算力时余额扣减成负数。
- **容错兜底与自动化对账**：实现订单超时自动关闭、主动查单补偿机制、全额/部分原路退款，以及每日自动与支付宝对账单核对。
- **实时状态同步体验**：后端收到支付回调后，通过 WebSocket 实时向前端收银台弹窗推送支付成功事件。

---

## 2. 技术栈与架构约束

### 2.1 仓库结构

- **Monorepo 架构**：使用 `pnpm` workspaces + Turborepo 管理，统一使用 `@repo/*` 作为包名 Scope：`apps/server`（`@repo/server`）、`apps/web`（`@repo/web`）、`packages/shared`（`@repo/shared`）、`packages/db`（`@repo/db`）。
- **依赖方向（禁止成环）**：`apps/web` / `apps/server` → `packages/shared`；`apps/server` → `packages/db` → `packages/shared`；前端严禁直接引用 `packages/db`。
- **路径别名 `@/`**：`apps/server` 与 `apps/web` 均将 `@/` 映射到各自 `src/`；跨包引用一律使用包名，严禁用 `@/` 穿透到其他包。
- **本地基础设施**：`docker-compose.dev.yml` 提供本地 Postgres 与 Redis，仅用于开发，生产环境不依赖。
- **代码质量**：统一使用 `@biomejs/biome` 做检查与格式化，禁止引入 ESLint / Prettier；TypeScript 必须开启 `strict: true`，严禁使用 `any`。
- **按需安装依赖**：严格在开发对应模块时按需安装依赖包，避免在项目初始化阶段一次性安装所有冗余依赖。

### 2.2 后端技术栈 (`apps/server` / `@repo/server`)

- **核心框架**：NestJS（TypeScript，按领域模块划分，Controller → Service → Repository 分层）
- **HTTP 适配器**：`@nestjs/platform-node` 的 `NodeAdapter`（直接运行在 `node:http` 上）
- **身份认证**：Better Auth（通过自定义 Controller / Middleware 挂载 `auth.handler` 适配 NestJS，禁止手写 JWT 签发或引入 Passport 替代）
- **数据库与 ORM**：PostgreSQL + Drizzle ORM（Schema 定义集中于 `packages/db`，迁移由 `drizzle-kit` 管理）
- **参数校验**：自写 `ZodValidationPipe`（基于 `zod` 的 `safeParse`，禁止引入 `class-validator`），DTO / Schema 统一抽离至 `@repo/shared`
- **配置注入**：启动时用 `zod` 校验 `process.env`（缺失或类型错误直接阻断启动），以 `@Global()` 的 `ConfigService` 注入使用；业务层禁止散读 `process.env`，不引入 `@nestjs/config`
- **缓存、分布式锁与队列**：`ioredis` + BullMQ（用于延迟关单、重试查单及分布式幂等锁）
- **实时通信**：Socket.IO（基于已认证的用户房间推送支付状态变更）
- **支付 SDK**：官方 `alipay-sdk`（处理 RSA2 非对称加密签名与回调验签；属业务领域补充依赖，仅在支付模块安装）
- **高精度金额计算**：`big.js`（严禁使用 JavaScript 原生浮点数直接进行金额运算）
- **唯一 ID 生成**：`uuidv7`（数据库主键，时间有序；不使用 Serial 自增）
- **时间处理**：`dayjs`（数据库统一存储 UTC 时间，明确处理时区转换）
- **国际化（i18n）**：`nestjs-i18n`（后端语言包 `zh-CN` / `en-US`，所有 API 错误码及 messageKey 必须支持多语言翻译）。（Phase 1 实现注记：改用自研 `apps/server/src/common/i18n`，未安装 `nestjs-i18n`；语言包与按 `Accept-Language` 翻译的行为保持一致）
- **按需依赖**：结构化日志 `nestjs-pino`；接口文档 `@nestjs/swagger` + `nestjs-zod` + `@scalar/nestjs-api-reference`

### 2.3 前端技术栈 (`apps/web` / `@repo/web`)

- **核心框架**：React + TypeScript + Vite
- **路由管理**：TanStack Router（类型安全路由；`routeTree.gen.ts` 自动生成，禁止手改）
- **服务端状态与数据请求**：`ky`（统一请求/响应拦截与错误处理）+ `@tanstack/react-query`（缓存与预取）
- **数据表格**：TanStack Table（用于展示订单列表、钱包资金流水及对账异常明细）
- **表单处理**：React Hook Form + `@hookform/resolvers/zod`
- **样式与组件库**：Tailwind CSS + Shadcn UI（图标统一使用 `lucide-react`）
- **轻提示**：`sonner`（统一展示后端翻译后的 `message`）
- **客户端全局状态**：`zustand`（仅用于主题、弹窗、侧边栏折叠等纯 UI 状态）
- **动画效果**：Motion（用于收银台状态切换与积分余额跳动动画）
- **数据可视化**：Recharts（用于管理后台的营收统计与对账数据看板）
- **国际化（i18n）**：`i18next` + `react-i18next`

---

## 3. 领域数据模型 (PostgreSQL / Drizzle)

所有涉及金额的字段必须统一以**“分”为最小整数单位（`BIGINT`）**存储。所有时间戳字段必须存储为 UTC 时间。

所有业务表主键统一使用 `uuidv7` 生成（PostgreSQL `uuid` 类型，时间有序，写入具备索引局部性），严禁使用自增 Serial 或随机 UUIDv4；对外可见的业务单号不使用主键，统一走 3.7 规则。

### 3.1 `products`（商品套餐表）

- `id`: UUID 主键（`uuidv7`）
- `name_key`: VARCHAR（商品名称的 i18n 翻译键）
- `type`: ENUM (`POINT_PACK` 算力点卡, `SUBSCRIPTION` 订阅会员)
- `price_cents`: BIGINT（售价，单位：分，例如 `1000` 代表 10.00 元）
- `points_amount`: BIGINT（若为 `POINT_PACK`，充值发放的积分数量）
- `duration_days`: INT（若为 `SUBSCRIPTION`，增加的会员有效天数）
- `is_active`: BOOLEAN（是否上架）
- `created_at`, `updated_at`: TIMESTAMP

### 3.2 `orders`（业务订单表）

- `id`: UUID 主键（`uuidv7`）
- `order_no`: VARCHAR UNIQUE（全局唯一业务订单号，生成规则见 3.7，格式 `TL` + 秒级时间戳 + Redis 日序列）
- `user_id`: VARCHAR 外键 -> users
- `product_id`: INT 外键 -> products
- `amount_cents`: BIGINT（订单应付金额，单位：分）
- `status`: ENUM (`PENDING` 待支付, `PAYING` 支付中, `PAID` 已支付, `CLOSED` 已关闭, `REFUNDED` 已全额退款, `PARTIALLY_REFUNDED` 部分退款)
- `expired_at`: TIMESTAMP（订单过期时间，默认为 `created_at + 15 分钟`）
- `paid_at`: TIMESTAMP NULL（实际支付成功时间）
- `created_at`, `updated_at`: TIMESTAMP

### 3.3 `payment_records`（支付渠道流水表）

- `id`: UUID 主键（`uuidv7`）
- `order_no`: VARCHAR 外键 -> orders.order_no
- `channel`: ENUM (`ALIPAY_SANDBOX`)
- `out_trade_no`: VARCHAR UNIQUE（商户侧传给支付宝的外部交易号）
- `trade_no`: VARCHAR UNIQUE NULL（支付宝系统内部生成的交易流水号）
- `amount_cents`: BIGINT（渠道交易金额，单位：分）
- `status`: ENUM (`INIT` 初始化, `SUCCESS` 成功, `FAILED` 失败, `CLOSED` 已关闭)
- `raw_notify_payload`: JSONB（完整保存支付宝异步回调的原始报文，用于排查与审计）
- `created_at`, `updated_at`: TIMESTAMP

### 3.4 `refund_records`（退款记录表）

- `id`: UUID 主键（`uuidv7`）
- `order_no`: VARCHAR 外键 -> orders.order_no
- `refund_no`: VARCHAR UNIQUE（商户侧生成的退款单号，作为 `out_request_no` 传给支付宝；生成规则同 3.7，前缀为 `RF`）
- `refund_amount_cents`: BIGINT（本次退款金额，单位：分）
- `status`: ENUM (`PROCESSING` 处理中, `SUCCESS` 退款成功, `FAILED` 退款失败)
- `reason`: TEXT（退款原因）
- `created_at`, `updated_at`: TIMESTAMP

### 3.5 `wallets`（用户钱包账户表）

- `user_id`: VARCHAR 主键 外键 -> users
- `balance`: BIGINT NOT NULL DEFAULT 0（当前可用算力积分余额）
- `subscription_expires_at`: TIMESTAMP NULL（当前订阅会员到期时间）
- `version`: INT NOT NULL DEFAULT 1（乐观锁版本号）
- `updated_at`: TIMESTAMP

### 3.6 `wallet_transactions`（钱包资金变动明细表 / 不可篡改账本）

- `id`: UUID 主键（`uuidv7`）
- `user_id`: VARCHAR 外键 -> users
- `type`: ENUM (`RECHARGE` 充值入账, `CONSUME` 算力消耗, `REFUND_DEDUCT` 退款扣回, `ADMIN_ADJUST` 人工调账)
- `amount`: BIGINT（变动数量：入账为正数，扣减为负数）
- `balance_before`: BIGINT（变动前余额）
- `balance_after`: BIGINT（变动后余额）
- `ref_no`: VARCHAR（关联的业务单号，如 `order_no` 或 `refund_no`）
- `created_at`: TIMESTAMP
- **数据库唯一约束**：建立联合唯一索引 `UNIQUE(user_id, type, ref_no)`，从数据库底层彻底杜绝重复入账。

### 3.7 业务单号生成规则（`order_no` / `refund_no`）

统一格式（22 位，符合支付宝 `out_trade_no` / `out_request_no` 规范：仅字母数字、≤64 位）：

```text
TL + 20261213173005 + 000123
│    │                │
前缀  秒级时间戳         Redis 日自增序列（6 位补零）
```

- **业务前缀**：订单 `TL`、退款 `RF`，便于日志过滤、对账与人工排查。
- **时间戳**：`dayjs().format('YYYYMMDDHHmmss')`，使单号天然按时间有序，支持范围查询。
- **自增序列**：Redis `INCR seq:order:{yyyyMMdd}`（按天一个 key，TTL 2 天，禁止按毫秒建 key），`INCR` 原子操作保证同一秒内并发不碰撞，补零到 6 位。
- **降级与兜底**：Redis 不可用时不做静默降级，直接抛出业务异常（下单链路本就依赖 Redis 锁与队列）；`order_no` / `refund_no` 的数据库 `UNIQUE` 约束为最终兜底，冲突时重试一次。
- **代码分层**：`packages/shared` 提供零依赖纯函数 `buildOrderNo(prefix, time, seq)`（可单测）；`apps/server` 的 `OrderNoService` 负责 Redis `INCR` 与异常处理，禁止把 Redis 依赖下沉到 shared。

---

## 4. 核心工程规范与安全不变量（Invariants）

1. **统一后端响应结构**：
   所有 HTTP 接口（无论成功或异常）必须由全局响应拦截器与全局异常过滤器包装为标准信封格式，**严禁直接裸返数据或数组**：

   ```json
   {
     "code": "SUCCESS",
     "messageKey": "common.ok",
     "message": "经后端 i18n 按 Accept-Language 翻译后的提示文案",
     "data": {},
     "timestamp": 1734092800000
   }
   ```

   - `code` 为字符串业务状态码（如 `SUCCESS`、`VALIDATION_ERROR`、`INTERNAL_ERROR` 或业务错误码），`messageKey` 供前端 `i18next` 二次翻译或覆写文案。
   - 业务异常统一抛出自定义 `BusinessException(ErrorCode, messageKey, params)`，严禁在 Service 中硬编码中英文提示。
   - 校验失败：`code: "VALIDATION_ERROR"`、`messageKey: "common.validation_error"`，`data` 为 `{ issues: [{ path, messageKey, message }] }`。
   - 系统级 500：隐藏堆栈与数据库底层报错，记录结构化日志后返回 `code: "INTERNAL_ERROR"`、`messageKey: "common.internal_error"`。
   - 分页接口 `data` 统一为 `{ items, total, page, pageSize }`；查询参数使用 `@repo/shared` 提供的 `paginationQuerySchema`，排序字段用 `z.enum([...])` 白名单约束，禁止自由字符串。
2. **异步回调（Webhook）安全与幂等性**：
   - 收到支付宝回调后，第一步必须调用 `alipaySdk.checkNotifySign` 验证 RSA2 签名，验签失败直接拒绝。
   - 必须核对回调报文中的 `app_id`，并通过 `payment_records` 将 `out_trade_no` 映射为业务订单号（禁止默认 `out_trade_no === order_no`），再核对 `total_amount`（使用 `big.js` 将支付宝返回的“元”转换为“分”后比对）与本地数据库订单完全一致。
   - 必须先获取 Redis 分布式锁（`lock:payment:${orderNo}`，回调、主动查单、超时关单三处入账入口共用同一 key），并在 PostgreSQL 数据库事务（`db.transaction`）中使用行级锁（`SELECT ... FOR UPDATE`）执行订单状态流转与钱包加款。
   - 严格在数据库事务成功提交（Commit）后，再向支付宝返回纯文本 `"success"`（HTTP 200）。
3. **订单状态机严格约束**：
   - 仅允许合法的状态跃迁：`PENDING -> PAID`、`PENDING -> CLOSED`、`PAID -> REFUNDED`、`PAID -> PARTIALLY_REFUNDED`。
   - 严禁非法状态跳跃（例如：若订单已超时 `CLOSED`，此时却收到支付宝的延迟支付成功回调，系统不得直接发放积分，而应记录异常告警并触发人工审核或原路退回）。
4. **主动查单补偿与超时自动关单（BullMQ）**：
   - 订单创建成功后，立即向 BullMQ 投递两类延迟任务：
     1. **主动查单任务**：在下单后 `+1分钟`、`+3分钟`、`+10分钟` 触发，调用 `alipay.trade.query` 主动查询支付宝交易状态，防止因本地内网穿透掉线导致漏接 Webhook。
     2. **超时关单任务**：在下单后 `+15分钟` 触发，若订单仍为 `PENDING`，则将其置为 `CLOSED` 并调用 `alipay.trade.close` 关闭外部交易。
5. **高并发积分扣减安全**：
   - 在模拟“AI 算力调用扣费”接口时，必须在单个数据库事务内执行原子更新语句（`UPDATE wallets SET balance = balance - $amount, version = version + 1 WHERE user_id = $uid AND balance >= $amount`），并同步写入 `wallet_transactions` 流水表，确保余额绝对不会扣成负数。
6. **通用中间件与基础设施**：
   - 统一在 `AppModule.configure` 或 `main.ts` 注册：`RequestIdMiddleware`（生成/透传 `X-Request-Id`）、`AccessLogMiddleware`（记录 `[requestId] method url status durationMs`，按 5xx/4xx/2xx 分级）、`SecurityHeadersMiddleware`（`nosniff`、`X-Frame-Options`、`Referrer-Policy`、COOP/CORP、HSTS）。
   - CORS 来源由 `CORS_ORIGINS`（逗号分隔）控制，并暴露 `X-Request-Id`；启用 `app.enableShutdownHooks()` 保证资源优雅释放。

---

## 5. 分阶段开发路线图

### Phase 1: Monorepo 初始化与核心基础设施

- 初始化 `pnpm` workspaces + Turborepo（`apps/server`、`apps/web`、`packages/shared`、`packages/db`），配置 `@/` 路径别名与 Biome。
- 配置 PostgreSQL、Drizzle ORM 数据表 Schema 与迁移脚本（`packages/db`）、Redis（`ioredis`）以及 Better Auth 认证。
- 实现 NestJS 全局异常过滤器、自写 `ZodValidationPipe`、基于 `zod` 校验 `process.env` 的 `ConfigService`，以及集成 `nestjs-i18n` 的统一响应拦截器。（实现注记：i18n 使用自研模块，未引入 `nestjs-i18n`）

### Phase 2: 商品目录、下单中心与支付宝沙箱对接

- 编写 Seed 脚本初始化示例 `POINT_PACK`（点卡）与 `SUBSCRIPTION`（月卡）商品数据。
- 实现 `OrderModule` 与 `PaymentModule`，接入电脑网站支付接口 `alipay.trade.page.pay`。
- 开发前端商城页面、收银台弹窗，并通过 Socket.IO 网关实现后端收到回调后向前端实时推送 `PAYMENT_SUCCESS` 事件。

### Phase 3: 异步回调处理、复式账本与 BullMQ 异步任务

- 实现 `/api/payments/alipay/notify` 回调接口，落地 RSA2 验签、Redis 分布式锁与数据库事务级幂等控制。
- 实现复式记账钱包入账逻辑，并开发一个模拟“AI 对话测试台（Prompt Playground）”接口，用于测试高并发场景下的积分扣减安全性。
- 实现 BullMQ 消费者，完成定时主动查单（`alipay.trade.query`）与 15 分钟超时自动关单（`alipay.trade.close`）。

### Phase 4: 退款闭环与自动化对账中心

- 实现管理后台退款流程（`alipay.trade.refund`）：发起退款前校验用户剩余积分是否充足，核销对应积分并写入 `refund_records` 与负向流水。
- 实现每日自动化对账服务（对接 `alipay.data.dataservice.bill.downloadurl.query` 并提供本地模拟账单生成器以便沙箱测试），自动识别“本地漏单”、“渠道无单”与“金额不一致”三类异常，并在管理后台通过 TanStack Table 与 Recharts 展示对账报表。
- 重定义为「管理员发起退款」：管理后台订单列表 → 发起退款 → 渠道原路退款 + 扣回积分 / 按未使用天数回退会员；用户侧不提供退款入口。
- 实现注记：本期对账只做本地模拟账单生成器与差异识别，真实账单下载（`alipay.data.dataservice.bill.downloadurl.query`）留待后续。

### Phase 5: 用户订单中心与退款申请工单（规划中，本期未实现）

- 新增用户侧「我的订单」页面：登录用户可分页查看自己的订单（商品、金额、状态、时间等），支持按状态筛选。
- 待支付订单支持继续支付（复用 `alipay.trade.page.pay`）与取消订单：取消前先向渠道查单，渠道已支付则转入入账流程，未支付则关闭渠道交易并关闭本地订单，保证并发与重复操作下不丢已支付资金，也不关闭已支付订单。
- 用户在已支付订单上发起退款申请，生成待处理工单（含申请原因、期望金额），不直接触发渠道退款；用户可查看自己的工单处理状态与驳回原因。
- 管理后台增加退款申请工单列表与审批：审批通过后复用 Phase 4 的退款链路执行退款（通过持久化幂等键防止重复退款与重复扣积分），驳回需记录原因；需要新增退款申请工单表与审批状态机。

---

## 6. 环境变量模板 (`.env.example`)

```env
DATABASE_URL="postgresql://user:password@localhost:5432/token_ledger"
REDIS_URL="redis://localhost:6379"
CORS_ORIGINS="http://localhost:5173"
BETTER_AUTH_SECRET="your-secret-key"
BETTER_AUTH_URL="http://localhost:3000/api/auth"

# 支付宝沙箱配置参数
ALIPAY_APP_ID=""
ALIPAY_GATEWAY="https://alipaydev.com"
ALIPAY_PRIVATE_KEY=""
ALIPAY_PUBLIC_KEY=""
ALIPAY_NOTIFY_URL="https://trycloudflare.com"
ALIPAY_RETURN_URL="http://localhost:5173/checkout/result"
```

---

## 7. 依赖版本基线（2026-12-13 核定）

版本以 npm registry 当日最新稳定版为准，仍遵守「按需安装」，下表是选型上限，不是一次性安装清单。

### 7.1 工程化与测试（根目录）

| 包                 | 版本      | 说明                                                                                                |
| ------------------ | --------- | --------------------------------------------------------------------------------------------------- |
| `typescript`       | `6.0.3`   | 不用 7.x：`@nestjs/swagger@12` 的 peer 仅支持 `^5.5 \|\| ^6`                                        |
| `@biomejs/biome`   | `2.6.11`  |                                                                                                     |
| `turbo`            | `2.11.14` |                                                                                                     |
| `vitest`           | `5.1.2`   | 要求 Node `^22.12 \|\| ^24 \|\| >=26`                                                               |
| `@playwright/test` | `1.66.0`  |                                                                                                     |
| `@types/node`      | `26.6.12` | 与本地 Node 26 对齐                                                                                 |
| `pnpm`             | `12.29.0` | 已作为 `packageManager` 锁定；Node 26 无 corepack，用 `npm i -g pnpm@12` 或 `pnpm self-update` 安装 |

### 7.2 共享包（`packages/shared`）

| 包           | 版本                                  |
| ------------ | ------------------------------------- |
| `zod`        | `4.6.7`                               |
| `dayjs`      | `1.11.23`                             |
| `big.js`     | `7.0.1`（配套 `@types/big.js@7.0.0`） |
| `es-toolkit` | `1.54.0`                              |
| `nanoid`     | `6.0.2`                               |
| `uuidv7`     | `1.2.1`                               |

### 7.3 后端（`apps/server` / `packages/db`）

| 包                                                                                  | 版本                          | 说明                                                         |
| ----------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------ |
| `@nestjs/core` `common` `platform-node` `websockets` `platform-socket.io` `testing` | `12.6.3`                      | 统一对齐 12.x                                                |
| `@nestjs/cli` / `@nestjs/schematics`                                                | `12.0.15` / `12.0.17`         | schematics 要求 TS 6                                         |
| `rxjs` / `reflect-metadata`                                                         | `7.8.2` / `0.2.2`             | Nest 12 的 peer 要求                                         |
| `drizzle-orm` / `drizzle-kit`                                                       | `1.0.0-rc.6`                  | 1.0 目前只有 RC，锁精确版本                                  |
| `pg`                                                                                | `8.23.1`                      |                                                              |
| `ioredis` / `bullmq`                                                                | `6.1.1` / `6.7.14`            |                                                              |
| `better-auth`                                                                       | `1.7.30`                      | peer 已支持 drizzle `>=1.0.0-rc.1`                           |
| `nestjs-i18n`                                                                       | `10.8.5`                      | Phase 1 未引入，改用自研 `common/i18n`                       |
| `socket.io`                                                                         | `4.8.4`                       | 与前端 client 同版本                                         |
| `alipay-sdk`                                                                        | `4.14.0`                      |                                                              |
| `nestjs-pino` / `pino` / `pino-http`                                                | `5.3.2` / `10.4.0` / `11.0.0` | 按需                                                         |
| `@nestjs/swagger` / `@scalar/nestjs-api-reference`                                  | `12.1.3` / `1.2.48`           | 按需                                                         |
| `nestjs-zod`                                                                        | 暂不引入                      | `5.6.0` 的 peer 仅到 Nest 11 / swagger 11，与 Nest 12 不兼容 |

### 7.4 前端（`apps/web`）

| 包                                                                   | 版本                                    |
| -------------------------------------------------------------------- | --------------------------------------- |
| `react` / `react-dom`                                                | `19.3.1`                                |
| `@types/react` / `@types/react-dom`                                  | `19.3.3` / `19.3.0`                     |
| `vite` / `@vitejs/plugin-react`                                      | `8.4.2` / `6.3.1`                       |
| `@tanstack/react-router` / `@tanstack/router-plugin`                 | `1.171.0` / `1.170.1`                   |
| `@tanstack/react-query`                                              | `5.108.7`                               |
| `@tanstack/react-table`                                              | `9.3.1`                                 |
| `ky`                                                                 | `2.3.0`                                 |
| `zustand`                                                            | `5.1.0`                                 |
| `react-hook-form` / `@hookform/resolvers`                            | `7.93.0` / `7.0.16`                     |
| `i18next` / `react-i18next`                                          | `27.2.12` / `18.0.3`                    |
| `tailwindcss` / `@tailwindcss/vite`                                  | `4.3.5`                                 |
| `shadcn`（CLI）                                                      | `4.24.1`                                |
| `lucide-react` / `sonner`                                            | `1.91.0` / `2.0.8`                      |
| `motion` / `recharts`                                                | `15.0.2` / `3.11.3`                     |
| `socket.io-client`                                                   | `4.8.4`                                 |
| `@dnd-kit/core` / `react-dropzone` / `react-markdown` / `remark-gfm` | `6.3.1` / `20.2.2` / `10.1.0` / `4.0.1` |

### 7.5 版本约束

- Node 基线提升至 `>=22.12`（`vitest@5`、`nestjs-pino`、`ky`、`i18next` 等均要求 22.12+），根 `package.json` 的 `engines` 需同步修改。
- `drizzle-orm` / `drizzle-kit` 的 1.0 为 RC，`pnpm add` 时必须写精确版本号，禁止 `^` 或 `latest` 自动漂移。
- 因 `nestjs-zod` 尚未支持 Nest 12，OpenAPI 文档链路暂缓，`ZodValidationPipe` 仍按自写实现。
