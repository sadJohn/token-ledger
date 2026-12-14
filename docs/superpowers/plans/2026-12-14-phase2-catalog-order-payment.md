# TokenLedger Phase 2 商品目录、下单中心与支付宝沙箱实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: 使用 executing-plans 逐任务实现本计划。步骤用 `- [ ]` 跟踪。

**Goal:** 打通「逛商城 → 下单 → 拉起支付宝沙箱收银台」的完整链路，交付可售商品目录、订单中心、支付发起接口与前端收银台弹窗，并提供 Socket.IO 实时通道供 Phase 3 回调推送使用。

**Architecture:** 契约先行：`@repo/shared` 新增商品/订单/支付 DTO、金额换算与单号纯函数；`packages/db` 提供幂等 seed；`apps/server` 按 Products → Orders → Payments → Realtime 四个领域模块落地，全部走 SessionGuard 与统一信封；`apps/web` 以 TanStack Query 消费商品与订单，ky 统一解包信封，登录使用 Better Auth 客户端，收银台订阅 Socket.IO 事件。

**Tech Stack:** NestJS 12.6.3（NodeAdapter）、Drizzle ORM 1.0.0-rc.6、alipay-sdk 4.14.0、Socket.IO 4.8.4、socket.io-client 4.8.4、better-auth 1.7.30、zod 4.6.7、big.js 7.0.1、dayjs 1.11.23、uuidv7 1.2.1、React 19.3.1 + TanStack Router/Query + ky 2.3.0。

**Spec:** `PROJECT_SPEC.md`（§3.1 products、§3.2 orders、§3.3 payment_records、§3.7 单号规则、§4 不变量、§5 Phase 2、§6 环境变量、§7 版本基线）。

## Global Constraints

- Node `>=22.12`；`packageManager: pnpm@12.29.0`；只用 pnpm，禁止 npm/yarn。
- 依赖写精确版本，禁止 `^`/`latest`：`alipay-sdk 4.14.0`、`socket.io 4.8.4`、`socket.io-client 4.8.4`、`@nestjs/websockets 12.6.3`、`@nestjs/platform-socket.io 12.6.3`、`big.js 7.0.1`、`@types/big.js 7.0.0`、`dayjs 1.11.23`、`uuidv7 1.2.1`、`better-auth 1.7.30`、`vitest 5.1.2`。
- 按需安装：仅在上面任务明确需要时安装；不得为未来 Phase 预装 `bullmq`、`recharts`、`zustand` 等。
- 所有金额是「分」整数（`BIGINT`）；元/分换算只能用 `big.js`，服务端与前端都从 `@repo/shared` 取函数，禁止任何原生浮点运算。
- 时间一律 UTC 存库；对外 DTO 用 ISO 字符串（`Date.prototype.toISOString()`）。
- 所有 HTTP 响应必须经全局信封（`code`/`messageKey`/`message`/`data`/`timestamp`），禁止裸返数组或对象。
- 业务错误必须 `throw new BusinessException(ErrorCode.X, MessageKey.X, params?, HttpStatus.Y)`；Service 中禁止硬编码中英文文案，新增 Key 必须同步 `apps/server/src/common/i18n/messages.ts` 的 zh-CN 与 en-US。
- shared / db / server 均为 ESM（`type: module`），相对导入必须带 `.js` 后缀；`apps/web` 用 Vite 解析，不带后缀。
- TypeScript `strict: true`、禁止 `any`；只允许 Biome，禁止 ESLint/Prettier。
- 业务层只通过 `ConfigService` 读配置，不引入 `@nestjs/config`；环境变量缺失必须阻断启动。
- 服务端单元测试用 vitest 直接 `new` 类并传入替身，**不使用** `@nestjs/testing`（esbuild 不产出装饰器元数据，DI 容器不可用）。
- 每个任务结束单独提交，Conventional Commits，scope 取包名（`shared`/`db`/`server`/`web`）。

## Review Focus

1. 未登录调用 `POST /api/orders` 必须得到 HTTP 401 + `code: "UNAUTHORIZED"` 信封，而不是 500 或跳转 → Task 4 `session.guard.test.ts`。
2. 下单传入不存在或已下架的商品必须返回 `PRODUCT_NOT_FOUND`，且绝不写入订单行 → Task 4 `orders.service.test.ts`。
3. Redis 不可用时下单必须失败并返回 `ORDER_NO_UNAVAILABLE`（503），绝不产生无单号或占位单号的订单 → Task 2 `order-no.service.test.ts` + Task 4「单号失败不落库」用例。
4. 1999 分订单传给支付宝的 `total_amount` 必须精确等于字符串 `"19.99"`，不得出现 `19.989999999` 或 `19.990` → Task 1 金额用例 + Task 5 支付宝跳转 URL 用例。
5. 已过期但仍为 `PENDING` 的订单发起支付必须被拒（`ORDER_EXPIRED`），且不生成支付流水与跳转链接 → Task 5 `payments.service.test.ts`。

---

### Task 1: 共享契约（商品/订单/支付 DTO、金额工具、错误码）

**Files:**

- Create: `packages/shared/src/utils/money.ts`
- Create: `packages/shared/src/schemas/product.ts`
- Create: `packages/shared/src/schemas/order.ts`
- Create: `packages/shared/src/schemas/payment.ts`
- Create: `packages/shared/test/money.test.ts`
- Create: `packages/shared/test/schemas.test.ts`
- Modify: `packages/shared/src/errors/error-codes.ts`
- Modify: `packages/shared/src/errors/message-keys.ts`
- Modify: `packages/shared/src/index.ts`
- Modify: `packages/shared/package.json`（新增 `big.js`、`@types/big.js`、`vitest` 与 `"test": "vitest run"`）

**Interfaces:**

- Consumes: 无
- Produces:
  - `centsToYuan(cents: number): string`（两位小数，四舍五入）
  - `yuanToCents(yuan: string): number`（四舍五入到整数分）
  - `ProductDto`、`productSchema`、`productTypeSchema`
  - `OrderDto`、`OrderStatus`、`orderStatusSchema`、`orderSchema`、`createOrderSchema`、`CreateOrderInput`
  - `pagePayRequestSchema`、`PagePayRequest`、`pagePayResultSchema`、`PagePayResult`
  - `ErrorCode.ProductNotFound | OrderNotFound | OrderExpired | OrderStatusInvalid | OrderNoUnavailable | PaymentInitFailed`
  - 对应 `MessageKey`：`product.error.not_found`、`order.error.not_found`、`order.error.expired`、`order.error.status_invalid`、`order.error.order_no_unavailable`、`payment.error.init_failed`

- [ ] **Step 1: 安装 shared 依赖**

```bash
pnpm --filter @repo/shared add big.js@7.0.1
pnpm --filter @repo/shared add -D @types/big.js@7.0.0 vitest@5.1.2
```

并在 `packages/shared/package.json` 的 `scripts` 增加 `"test": "vitest run"`。

- [ ] **Step 2: 写金额换算的失败测试**

`packages/shared/test/money.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { centsToYuan, yuanToCents } from '../src/utils/money.js'

describe('centsToYuan', () => {
  it('1999 分输出 19.99', () => expect(centsToYuan(1999)).toBe('19.99'))
  it('0 分输出 0.00', () => expect(centsToYuan(0)).toBe('0.00'))
  it('1 分输出 0.01', () => expect(centsToYuan(1)).toBe('0.01'))
  it('避免浮点误差：1010 分输出 10.10', () => expect(centsToYuan(1010)).toBe('10.10'))
})

describe('yuanToCents', () => {
  it('19.99 元换算 1999 分', () => expect(yuanToCents('19.99')).toBe(1999))
  it('0.1 元换算 10 分', () => expect(yuanToCents('0.1')).toBe(10))
  it('19.999 元四舍五入为 2000 分', () => expect(yuanToCents('19.999')).toBe(2000))
  it('往返换算保持一致', () => expect(centsToYuan(yuanToCents('123.45'))).toBe('123.45'))
})
```

- [ ] **Step 3: 运行测试确认失败**

```bash
pnpm --filter @repo/shared test
```

Expected: FAIL，`Cannot find module '../src/utils/money.js'`。

- [ ] **Step 4: 实现 `packages/shared/src/utils/money.ts`**

```ts
import Big from 'big.js'

/** 分 -> 元字符串（两位小数）。支付宝 total_amount 只接受两位小数的元。 */
export function centsToYuan(cents: number): string

/** 元字符串 -> 分整数，四舍五入（用 Big.roundHalfUp 显式指定）。 */
export function yuanToCents(yuan: string): number
```

- [ ] **Step 5: 运行测试确认通过**

```bash
pnpm --filter @repo/shared test
```

Expected: PASS，7 个用例全绿。

- [ ] **Step 6: 写 DTO 校验测试**

`packages/shared/test/schemas.test.ts`：覆盖三条——`createOrderSchema.safeParse({ productId: 'not-a-uuid' }).success === false`；`createOrderSchema.safeParse({ productId: <合法 uuid> }).success === true`；`orderStatusSchema.safeParse('PAYING').success === true` 且 `orderStatusSchema.safeParse('UNKNOWN').success === false`。

- [ ] **Step 7: 运行测试确认失败**

```bash
pnpm --filter @repo/shared test
```

Expected: FAIL，`Cannot find module '../src/schemas/order.js'`。

- [ ] **Step 8: 实现三个 schema 文件**

`schemas/product.ts`：

```ts
import { z } from 'zod'

export const productTypeSchema = z.enum(['POINT_PACK', 'SUBSCRIPTION'])
export type ProductType = z.infer<typeof productTypeSchema>

export const productSchema = z.object({
  id: z.uuid(),
  nameKey: z.string(),
  type: productTypeSchema,
  priceCents: z.number().int().positive(),
  pointsAmount: z.number().int().nonnegative(),
  durationDays: z.number().int().nonnegative(),
})
export type ProductDto = z.infer<typeof productSchema>
```

`schemas/order.ts`：

```ts
import { z } from 'zod'

export const orderStatusSchema = z.enum([
  'PENDING',
  'PAYING',
  'PAID',
  'CLOSED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
])
export type OrderStatus = z.infer<typeof orderStatusSchema>

export const orderSchema = z.object({
  orderNo: z.string(),
  productId: z.uuid(),
  productNameKey: z.string(),
  amountCents: z.number().int().nonnegative(),
  status: orderStatusSchema,
  expiredAt: z.string(),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
})
export type OrderDto = z.infer<typeof orderSchema>

export const createOrderSchema = z.object({ productId: z.uuid() })
export type CreateOrderInput = z.infer<typeof createOrderSchema>
```

`schemas/payment.ts`：

```ts
import { z } from 'zod'

export const pagePayRequestSchema = z.object({ orderNo: z.string().min(1).max(64) })
export type PagePayRequest = z.infer<typeof pagePayRequestSchema>

export const pagePayResultSchema = z.object({ payUrl: z.url() })
export type PagePayResult = z.infer<typeof pagePayResultSchema>
```

- [ ] **Step 9: 扩展错误码与翻译 Key**

`error-codes.ts` 增加：`ProductNotFound: 'PRODUCT_NOT_FOUND'`、`OrderNotFound: 'ORDER_NOT_FOUND'`、`OrderExpired: 'ORDER_EXPIRED'`、`OrderStatusInvalid: 'ORDER_STATUS_INVALID'`、`OrderNoUnavailable: 'ORDER_NO_UNAVAILABLE'`、`PaymentInitFailed: 'PAYMENT_INIT_FAILED'`。

`message-keys.ts` 增加同名映射：`ProductNotFound: 'product.error.not_found'`、`OrderNotFound: 'order.error.not_found'`、`OrderExpired: 'order.error.expired'`、`OrderStatusInvalid: 'order.error.status_invalid'`、`OrderNoUnavailable: 'order.error.order_no_unavailable'`、`PaymentInitFailed: 'payment.error.init_failed'`。

`src/index.ts` 追加导出 `./schemas/order.js`、`./schemas/payment.js`、`./schemas/product.js`、`./utils/money.js`。

- [ ] **Step 10: 运行测试与构建**

```bash
pnpm --filter @repo/shared test
pnpm --filter @repo/shared build
pnpm --filter @repo/shared typecheck
```

Expected: 测试全绿，构建与类型检查 0 错误。

- [ ] **Step 11: 提交**

```bash
git add packages/shared
git commit -m "feat(shared): 新增商品订单支付契约与金额换算工具"
```

---

### Task 2: 单号生成（shared 纯函数 + server Redis 序列服务）

**Files:**

- Create: `packages/shared/src/utils/order-no.ts`
- Create: `packages/shared/test/order-no.test.ts`
- Modify: `packages/shared/src/index.ts`
- Modify: `packages/shared/package.json`（新增 `dayjs@1.11.23`）
- Create: `apps/server/src/modules/order-no/order-no.service.ts`
- Create: `apps/server/src/modules/order-no/order-no.module.ts`
- Create: `apps/server/vitest.config.ts`
- Create: `apps/server/test/setup.ts`
- Create: `apps/server/test/order-no.service.test.ts`
- Modify: `apps/server/package.json`（新增 `dayjs`、`uuidv7` 依赖与 `"test": "vitest run"`）
- Modify: `apps/server/src/modules/redis/redis.service.ts`（`commandTimeout: 2000`）
- Modify: `apps/server/src/app.module.ts`（imports 增加 `OrderNoModule`）
- Modify: `apps/server/src/common/i18n/messages.ts`（补 6 个新 Key 的 zh-CN / en-US 文案）

**Interfaces:**

- Consumes: `RedisService.getClient(): Redis`（已存在）、`BusinessException`、`ErrorCode/MessageKey`
- Produces:
  - `OrderNoPrefix = 'TL' | 'RF'`
  - `buildOrderNo(prefix: OrderNoPrefix, time: Date, seq: number): string`（22 位；`seq` 超出 1..999999 抛 `RangeError`）
  - `OrderNoService.next(prefix: OrderNoPrefix): Promise<string>`

- [ ] **Step 1: 安装依赖**

```bash
pnpm --filter @repo/shared add dayjs@1.11.23
pnpm --filter @repo/server add dayjs@1.11.23 uuidv7@1.2.1
```

在 `apps/server/package.json` 的 `scripts` 增加 `"test": "vitest run"`。

- [ ] **Step 2: 写单号纯函数的失败测试**

`packages/shared/test/order-no.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { buildOrderNo } from '../src/utils/order-no.js'

describe('buildOrderNo', () => {
  it('拼出 22 位订单号', () => {
    expect(buildOrderNo('TL', new Date(2026, 11, 13, 17, 30, 5), 123)).toBe(
      'TL20261213173005000123',
    )
  })
  it('序列补零到 6 位', () => {
    expect(buildOrderNo('RF', new Date(2026, 11, 13, 17, 30, 5), 1)).toBe('RF20261213173005000001')
  })
  it('序列超过 999999 抛 RangeError', () => {
    expect(() => buildOrderNo('TL', new Date(), 1_000_000)).toThrow(RangeError)
  })
  it('序列小于 1 抛 RangeError', () => {
    expect(() => buildOrderNo('TL', new Date(), 0)).toThrow(RangeError)
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

```bash
pnpm --filter @repo/shared test test/order-no.test.ts
```

Expected: FAIL，`Cannot find module '../src/utils/order-no.js'`。

- [ ] **Step 4: 实现 `packages/shared/src/utils/order-no.ts`**

```ts
import dayjs from 'dayjs'

export type OrderNoPrefix = 'TL' | 'RF'

/** 业务单号：前缀 + 秒级时间戳 + 6 位日序列，共 22 位（spec §3.7）。 */
export function buildOrderNo(prefix: OrderNoPrefix, time: Date, seq: number): string
```

实现要点：`seq` 必须为整数且落在 `1..999999`，否则抛 `RangeError`；时间部分用 `dayjs(time).format('YYYYMMDDHHmmss')`；序列 `String(seq).padStart(6, '0')`。补导出到 `src/index.ts`。

- [ ] **Step 5: 运行测试确认通过**

```bash
pnpm --filter @repo/shared test
pnpm --filter @repo/shared build
```

Expected: PASS 且构建成功（server 测试依赖 shared 的 `dist`）。

- [ ] **Step 6: 准备 server 测试环境**

`apps/server/vitest.config.ts`：

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { setupFiles: ['./test/setup.ts'] },
})
```

`apps/server/test/setup.ts` 在任何模块导入前给 `process.env` 填可用的假值（`DATABASE_URL`、`REDIS_URL`、`BETTER_AUTH_SECRET`（≥32 字符）、`BETTER_AUTH_URL`、`CORS_ORIGINS`、以及 Task 5 新增的 `ALIPAY_*` 六个变量），因为 `apps/server/src/config/env.ts` 在模块加载时即校验并抛错。

- [ ] **Step 7: 写 Redis 序列服务的失败测试**

`apps/server/test/order-no.service.test.ts`：

```ts
import { ErrorCode } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import type { RedisService } from '../src/modules/redis/redis.service.js'
import { OrderNoService } from '../src/modules/order-no/order-no.service.js'

function fakeRedis(overrides: { incr?: () => Promise<number>; expire?: () => Promise<number> }) {
  const incr = vi.fn(overrides.incr ?? (async () => 123))
  const expire = vi.fn(overrides.expire ?? (async () => 1))
  return {
    service: { getClient: () => ({ incr, expire }) } as unknown as RedisService,
    incr,
    expire,
  }
}

describe('OrderNoService.next', () => {
  it('首次序列自增时设置 2 天 TTL 并返回 22 位单号', async () => {
    const { service, expire } = fakeRedis({ incr: async () => 1 })
    const orderNo = await new OrderNoService(service).next('TL')

    expect(orderNo).toMatch(/^TL\d{14}000001$/)
    expect(expire).toHaveBeenCalledTimes(1)
  })

  it('Redis 不可用时抛 ORDER_NO_UNAVAILABLE 业务异常（503）', async () => {
    const { service } = fakeRedis({
      incr: async () => {
        throw new Error('connect ECONNREFUSED')
      },
    })

    const error = await new OrderNoService(service).next('TL').catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.OrderNoUnavailable)
    expect((error as BusinessException).getStatus()).toBe(503)
  })
})
```

- [ ] **Step 8: 运行测试确认失败**

```bash
pnpm --filter @repo/server test test/order-no.service.test.ts
```

Expected: FAIL，`Cannot find module '../src/modules/order-no/order-no.service.js'`。

- [ ] **Step 9: 实现 `OrderNoService`**

```ts
@Injectable()
export class OrderNoService {
  constructor(private readonly redisService: RedisService) {}

  /** Redis 日序列 INCR；任一步失败直接抛 ORDER_NO_UNAVAILABLE，不降级。 */
  async next(prefix: OrderNoPrefix): Promise<string>
}
```

实现要点：key 用 `seq:order:${dayjs().format('YYYYMMDD')}`；`seq === 1` 时 `expire(key, 172800)`；返回 `buildOrderNo(prefix, new Date(), seq)`；所有 Redis 异常 catch 后抛 `new BusinessException(ErrorCode.OrderNoUnavailable, MessageKey.OrderNoUnavailable, undefined, HttpStatus.SERVICE_UNAVAILABLE)`。

同时给 `redis.service.ts` 的 `new Redis(url, { maxRetriesPerRequest: null, commandTimeout: 2000 })` 补 `commandTimeout`，避免 Redis 挂起时单号请求无限等待。

- [ ] **Step 10: 注册模块并运行测试**

`order-no.module.ts`：`providers/exports: [OrderNoService]`；`app.module.ts` 的 `imports` 增加 `OrderNoModule`。

```bash
pnpm --filter @repo/server test
pnpm --filter @repo/server typecheck
```

Expected: 测试全绿，类型检查 0 错误。

- [ ] **Step 11: 提交**

```bash
git add packages/shared apps/server
git commit -m "feat(server): 实现 Redis 日序列单号服务与纯函数"
```

---

### Task 3: 商品 Seed 与商品目录接口

**Files:**

- Create: `packages/db/src/seed-data.ts`
- Create: `packages/db/src/seed.ts`
- Create: `packages/db/test/seed-data.test.ts`
- Modify: `packages/db/package.json`（新增 `"db:seed": "tsc -p tsconfig.json && node dist/seed.js"`）
- Create: `apps/server/src/modules/products/products.repository.ts`
- Create: `apps/server/src/modules/products/products.service.ts`
- Create: `apps/server/src/modules/products/products.controller.ts`
- Create: `apps/server/src/modules/products/products.module.ts`
- Modify: `apps/server/src/app.module.ts`

**Interfaces:**

- Consumes: `@repo/db` 的 `db`、`products`、`Product` 行类型；`productSchema/ProductDto`
- Produces:
  - `seedProducts: NewProduct[]`（两个固定 UUID 的商品）
  - `ProductsService.listActive(): Promise<ProductDto[]>`
  - `ProductsService.findActiveById(id: string): Promise<ProductDto | null>`
  - `GET /api/products` → `ProductDto[]`（公开，无鉴权）

- [ ] **Step 1: 写 seed 数据的失败测试**

`packages/db/test/seed-data.test.ts`（纯数据断言，不连库）：

```ts
import { describe, expect, it } from 'vitest'
import { seedProducts } from '../src/seed-data.js'

describe('seedProducts', () => {
  it('包含 1 个算力点卡与 1 个订阅商品', () => {
    expect(seedProducts.map((item) => item.type).sort()).toEqual(['POINT_PACK', 'SUBSCRIPTION'])
  })
  it('点卡 1000 分兑 1000 积分，订阅 3000 分得 30 天', () => {
    const pack = seedProducts.find((item) => item.type === 'POINT_PACK')
    const sub = seedProducts.find((item) => item.type === 'SUBSCRIPTION')
    expect(pack).toMatchObject({ priceCents: 1000, pointsAmount: 1000, durationDays: 0 })
    expect(sub).toMatchObject({ priceCents: 3000, pointsAmount: 0, durationDays: 30 })
  })
  it('ID 固定且唯一，均为合法 uuid v7', () => {
    const ids = seedProducts.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids)
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

```bash
pnpm --filter @repo/db test test/seed-data.test.ts
```

Expected: FAIL，`Cannot find module '../src/seed-data.js'`。

- [ ] **Step 3: 实现 `packages/db/src/seed-data.ts`**

导出 `seedProducts: NewProduct[]`，两条固定记录：

| id                                     | nameKey                          | type           | priceCents | pointsAmount | durationDays |
| -------------------------------------- | -------------------------------- | -------------- | ---------- | ------------ | ------------ |
| `0192f4c2-0000-7000-8000-000000000001` | `products.point_pack_1000.name`  | `POINT_PACK`   | `1000`     | `1000`       | `0`          |
| `0192f4c2-0000-7000-8000-000000000002` | `products.subscription_30d.name` | `SUBSCRIPTION` | `3000`     | `0`          | `30`         |

两条 `isActive: true`。

- [ ] **Step 4: 实现 `packages/db/src/seed.ts`**

要点：与 `drizzle.config.ts` 相同方式加载仓库根 `.env`（`process.loadEnvFile(new URL('../../.env', import.meta.url))`，存在才加载，且必须在 `import('../src/client.js')` 之前执行——用 `await import('./client.js')` 或在文件顶部先 `loadEnvFile` 再静态导入会因 ESM 提升失效，因此改为动态 `await import('./client.js')`）；对每条 `seedProducts` 执行 `db.insert(products).values(item).onConflictDoUpdate({ target: products.id, set: { ...条目去掉 id } })`，保证重复执行幂等且能刷新价格；结束后 `await pool.end()` 并打印写入数量。

- [ ] **Step 5: 运行测试并生成迁移/执行 seed**

```bash
pnpm --filter @repo/db test test/seed-data.test.ts
pnpm --filter @repo/db build
pnpm --filter @repo/db db:seed
pnpm --filter @repo/db db:seed   # 连续两次验证幂等
```

Expected: 测试 PASS；两次 seed 均成功；`SELECT count(*) FROM products` 为 2。

- [ ] **Step 6: 实现 Products 模块**

`products.repository.ts`：

```ts
@Injectable()
export class ProductsRepository {
  async listActive(): Promise<ProductEntity[]>
  async findActiveById(id: string): Promise<ProductEntity | null>
}
```

`ProductEntity = typeof products.$inferSelect`；查询条件 `eq(products.isActive, true)`，`listActive` 按 `createdAt` 升序。

`products.service.ts`：

```ts
@Injectable()
export class ProductsService {
  constructor(private readonly repository: ProductsRepository) {}
  async listActive(): Promise<ProductDto[]>
  async findActiveById(id: string): Promise<ProductDto | null>
}
```

映射函数 `toProductDto(row: ProductEntity): ProductDto` 只保留 `id/nameKey/type/priceCents/pointsAmount/durationDays` 六个字段（不向前端泄露 `isActive`、时间戳）。

`products.controller.ts`：`@Controller('products')` + `@Get()`，直接 `return this.productsService.listActive()`（信封由全局拦截器补）。不挂守卫。

`products.module.ts`：`providers: [ProductsRepository, ProductsService]`，`exports: [ProductsService]`。

- [ ] **Step 7: 手动验证接口**

```bash
pnpm --filter @repo/server dev
curl -s http://localhost:3000/api/products
```

Expected：`code: "SUCCESS"`，`data` 为 2 条商品，均无 `isActive` 字段。

- [ ] **Step 8: 提交**

```bash
git add packages/db apps/server
git commit -m "feat(server): 新增商品 seed 与商品目录接口"
```

---

### Task 4: 会话守卫与订单中心

**Files:**

- Create: `apps/server/src/modules/auth/auth.service.ts`
- Create: `apps/server/src/modules/auth/auth.module.ts`
- Create: `apps/server/src/common/guards/session.guard.ts`
- Create: `apps/server/src/common/decorators/current-user.decorator.ts`
- Create: `apps/server/src/modules/orders/orders.repository.ts`
- Create: `apps/server/src/modules/orders/orders.service.ts`
- Create: `apps/server/src/modules/orders/orders.controller.ts`
- Create: `apps/server/src/modules/orders/orders.module.ts`
- Create: `apps/server/test/session.guard.test.ts`
- Create: `apps/server/test/orders.service.test.ts`
- Modify: `apps/server/src/app.module.ts`

**Interfaces:**

- Consumes: `buildOrderNo`（经 `OrderNoService`）、`ProductsService.findActiveById`、`db`/`orders`
- Produces:
  - `SessionUser { id: string; email: string }`
  - `AuthService.getSession(headers: IncomingHttpHeaders): Promise<SessionUser | null>`
  - `SessionGuard`（未登录抛 `BusinessException(ErrorCode.Unauthorized, MessageKey.Unauthorized, undefined, 401)` 并挂 `request.user`）
  - `CurrentUser()` 参数装饰器
  - `OrderWithProduct { order: OrderEntity; productNameKey: string }`
  - `OrdersService.create(userId: string, input: CreateOrderInput): Promise<OrderDto>`
  - `OrdersService.getOwnedOrder(userId: string, orderNo: string): Promise<OrderWithProduct>`
  - `POST /api/orders`、`GET /api/orders/:orderNo`

- [ ] **Step 1: 写会话守卫的失败测试**

`apps/server/test/session.guard.test.ts`：

```ts
import { ErrorCode } from '@repo/shared'
import type { ExecutionContext } from '@nestjs/common'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import { SessionGuard } from '../src/common/guards/session.guard.js'
import type { AuthService } from '../src/modules/auth/auth.service.js'

function contextWith(request: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext
}

describe('SessionGuard', () => {
  it('无会话时抛 401 UNAUTHORIZED 业务异常', async () => {
    const authService = { getSession: vi.fn(async () => null) } as unknown as AuthService
    const guard = new SessionGuard(authService)

    const error = await guard
      .canActivate(contextWith({ headers: {} }))
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.Unauthorized)
    expect((error as BusinessException).getStatus()).toBe(401)
  })

  it('有会话时把用户挂到 request.user 并放行', async () => {
    const authService = {
      getSession: vi.fn(async () => ({ id: 'u1', email: 'u1@test.local' })),
    } as unknown as AuthService
    const request: Record<string, unknown> = { headers: {} }

    await expect(new SessionGuard(authService).canActivate(contextWith(request))).resolves.toBe(
      true,
    )
    expect(request.user).toEqual({ id: 'u1', email: 'u1@test.local' })
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

```bash
pnpm --filter @repo/server test test/session.guard.test.ts
```

Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 AuthService / AuthModule / SessionGuard / CurrentUser**

`auth.service.ts`：`getSession` 通过 `fromNodeHeaders(headers)`（来自 `better-auth/node`）调用 `auth.api.getSession({ headers })`，无会话返回 `null`，有则返回 `{ id: session.user.id, email: session.user.email }`。

`auth.module.ts`：`@Global()` + `providers/exports: [AuthService]`；`app.module.ts` 导入它。

`session.guard.ts`：`@Injectable()`，构造函数注入 `AuthService`；`canActivate` 读 `context.switchToHttp().getRequest<NodeRequest>()`，未登录抛上述 401 异常，已登录写 `(request as AuthenticatedRequest).user` 并返回 `true`。

`current-user.decorator.ts`：`export const CurrentUser = createParamDecorator(...)`，返回 `request.user`；同文件导出 `interface AuthenticatedRequest extends NodeRequest { user: SessionUser }`。

- [ ] **Step 4: 运行测试确认通过**

```bash
pnpm --filter @repo/server test test/session.guard.test.ts
```

Expected: PASS。

- [ ] **Step 5: 写订单服务的失败测试**

`apps/server/test/orders.service.test.ts` 覆盖四个用例（全部用替身，不连库）：

```ts
// 1) 商品不存在 -> PRODUCT_NOT_FOUND，且不写入订单
// 2) 单号服务抛 ORDER_NO_UNAVAILABLE -> 异常透传，且不写入订单（Review Focus 3）
// 3) 正常下单 -> amountCents 取商品价 1999，orderNo 取单号服务返回值，状态 PENDING
// 4) getOwnedOrder 命中他人订单 -> ORDER_NOT_FOUND（不泄露存在性）
```

第一个用例断言示例：

```ts
const error = await service.create('u1', { productId: 'p1' }).catch((caught: unknown) => caught)

expect(error).toBeInstanceOf(BusinessException)
expect((error as BusinessException).code).toBe(ErrorCode.ProductNotFound)
expect(insert).not.toHaveBeenCalled()
```

替身约定：`ProductsService` 替身 `{ findActiveById: vi.fn() }`；`OrderNoService` 替身 `{ next: vi.fn() }`；`OrdersRepository` 替身 `{ insert: vi.fn(), findWithProductByOrderNo: vi.fn() }`，`insert` 回显入参并补 `id/createdAt/updatedAt`。实例化按构造函数顺序：`new OrdersService(repository, productsService, orderNoService)`。

- [ ] **Step 6: 运行测试确认失败**

```bash
pnpm --filter @repo/server test test/orders.service.test.ts
```

Expected: FAIL，模块不存在。

- [ ] **Step 7: 实现订单仓储、服务、控制器与模块**

`orders.repository.ts`：

```ts
@Injectable()
export class OrdersRepository {
  async insert(values: NewOrderRow): Promise<OrderEntity>
  async findWithProductByOrderNo(orderNo: string): Promise<OrderWithProduct | null>
}
```

`NewOrderRow` 由 `typeof orders.$inferInsert` 派生；`findWithProductByOrderNo` 用 `innerJoin(products, eq(orders.productId, products.id))` 同时取 `productNameKey: products.nameKey`。

`orders.service.ts`：

```ts
@Injectable()
export class OrdersService {
  constructor(
    private readonly repository: OrdersRepository,
    private readonly productsService: ProductsService,
    private readonly orderNoService: OrderNoService,
  ) {}

  async create(userId: string, input: CreateOrderInput): Promise<OrderDto>
  async getOwnedOrder(userId: string, orderNo: string): Promise<OrderWithProduct>
}
```

`create` 顺序固定：查在售商品（查不到抛 `ProductNotFound`，404）→ `orderNoService.next('TL')` → 插入订单（`id: uuidv7()`、`amountCents: product.priceCents`、`expiredAt: new Date(Date.now() + 15 * 60 * 1000)`、状态默认 `PENDING`）→ `toOrderDto`。**先取单号再插入**，保证单号失败不落库。

`toOrderDto(row: OrderWithProduct): OrderDto`：`expiredAt/createdAt/paidAt` 用 `toISOString()`，`paidAt` 为 `null` 时保持 `null`。

`getOwnedOrder`：查不到或 `order.userId !== userId` 一律抛 `BusinessException(ErrorCode.OrderNotFound, MessageKey.OrderNotFound, undefined, 404)`。

`orders.controller.ts`：`@Controller('orders')` + `@UseGuards(SessionGuard)`；`@Post()` 用 `@Body(new ZodValidationPipe(createOrderSchema))`；`@Get(':orderNo')` 用 `@CurrentUser()`。`create` 直接返回服务结果（已是 `OrderDto`）；`get` 必须显式 `return toOrderDto(await this.ordersService.getOwnedOrder(user.id, orderNo))`，避免把 `userId`/主键等内部字段透给前端。`toOrderDto` 从 `orders.service.ts` 具名导出。

`orders.module.ts`：`imports: [ProductsModule, OrderNoModule]`，`providers: [OrdersRepository, OrdersService, SessionGuard]`，`exports: [OrdersService]`；`app.module.ts` 导入 `OrdersModule`。

- [ ] **Step 8: 运行测试与类型检查**

```bash
pnpm --filter @repo/server test
pnpm --filter @repo/server typecheck
```

Expected: 全绿。

- [ ] **Step 9: 手动验证 401 信封**

```bash
curl -s -X POST http://localhost:3000/api/orders -H 'content-type: application/json' -d '{"productId":"0192f4c2-0000-7000-8000-000000000001"}'
```

Expected：HTTP 401，`{"code":"UNAUTHORIZED","messageKey":"common.unauthorized",...}`。

- [ ] **Step 10: 提交**

```bash
git add apps/server
git commit -m "feat(server): 新增会话守卫与订单中心接口"
```

---

### Task 5: 支付宝电脑网站支付

**Files:**

- Modify: `apps/server/src/config/env.ts`（新增 6 个 `ALIPAY_*` 必填变量）
- Modify: `.env.example`
- Create: `apps/server/src/modules/payments/alipay.service.ts`
- Create: `apps/server/src/modules/payments/payments.repository.ts`
- Create: `apps/server/src/modules/payments/payments.service.ts`
- Create: `apps/server/src/modules/payments/payments.controller.ts`
- Create: `apps/server/src/modules/payments/payments.module.ts`
- Create: `apps/server/test/alipay.service.test.ts`
- Create: `apps/server/test/payments.service.test.ts`
- Modify: `apps/server/src/app.module.ts`

**Interfaces:**

- Consumes: `OrdersService.getOwnedOrder`、`centsToYuan`、`ConfigService`
- Produces:
  - `AlipayOptions { appId; gateway; privateKey; publicKey; notifyUrl; returnUrl }`、`ALIPAY_OPTIONS` 注入令牌
  - `AlipayService.createPagePayUrl(input: { orderNo: string; amountCents: number; subject: string }): string`
  - `PaymentsService.createPagePay(userId: string, orderNo: string): Promise<PagePayResult>`
  - `POST /api/payments/alipay/page-pay`

- [ ] **Step 1: 安装支付宝 SDK**

```bash
pnpm --filter @repo/server add alipay-sdk@4.14.0
```

- [ ] **Step 2: 写支付宝跳转 URL 的失败测试**

`apps/server/test/alipay.service.test.ts`：

```ts
import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { AlipayService } from '../src/modules/payments/alipay.service.js'

function options() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  })
  return {
    appId: '9021000000000000',
    gateway: 'https://openapi-sandbox.dl.alipaydev.com/gateway.do',
    privateKey,
    publicKey,
    notifyUrl: 'https://example.com/api/payments/alipay/notify',
    returnUrl: 'http://localhost:5173/checkout/result',
  }
}

describe('AlipayService.createPagePayUrl', () => {
  it('1999 分转成 total_amount 字符串 "19.99"', () => {
    const url = new AlipayService(options()).createPagePayUrl({
      orderNo: 'TL20261213173005000123',
      amountCents: 1999,
      subject: 'products.point_pack_1000.name',
    })
    const bizContent = JSON.parse(new URL(url).searchParams.get('biz_content') ?? '{}')

    expect(bizContent.total_amount).toBe('19.99')
    expect(bizContent.out_trade_no).toBe('TL20261213173005000123')
    expect(bizContent.product_code).toBe('FAST_INSTANT_TRADE_PAY')
  })

  it('跳转 URL 带 method、return_url 与 notify_url', () => {
    const url = new URL(
      new AlipayService(options()).createPagePayUrl({
        orderNo: 'TL20261213173005000123',
        amountCents: 1000,
        subject: 's',
      }),
    )

    expect(url.searchParams.get('method')).toBe('alipay.trade.page.pay')
    expect(url.searchParams.get('return_url')).toBe('http://localhost:5173/checkout/result')
    expect(url.searchParams.get('notify_url')).toBe(
      'https://example.com/api/payments/alipay/notify',
    )
    expect(url.searchParams.get('sign')).toBeTruthy()
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

```bash
pnpm --filter @repo/server test test/alipay.service.test.ts
```

Expected: FAIL，模块不存在。

- [ ] **Step 4: 实现 `AlipayService`**

```ts
export interface AlipayOptions {
  appId: string
  gateway: string
  privateKey: string
  publicKey: string
  notifyUrl: string
  returnUrl: string
}
export const ALIPAY_OPTIONS = 'ALIPAY_OPTIONS'

@Injectable()
export class AlipayService {
  constructor(@Inject(ALIPAY_OPTIONS) private readonly options: AlipayOptions) {}

  createPagePayUrl(input: { orderNo: string; amountCents: number; subject: string }): string
}
```

实现要点：构造 `new AlipaySdk({ appId, privateKey: normalizeKey(privateKey), alipayPublicKey: normalizeKey(publicKey), gateway, signType: 'RSA2' })`；`normalizeKey` 把字面量 `\n` 还原为换行；调用 `sdk.pageExec('alipay.trade.page.pay', { method: 'GET', returnUrl, notifyUrl, bizContent: { out_trade_no, total_amount: centsToYuan(amountCents), subject, product_code: 'FAST_INSTANT_TRADE_PAY' } })` 并返回其字符串结果。

- [ ] **Step 5: 运行测试确认通过**

```bash
pnpm --filter @repo/server test test/alipay.service.test.ts
```

Expected: PASS。

- [ ] **Step 6: 写支付服务的失败测试**

`apps/server/test/payments.service.test.ts` 覆盖三个用例：

```ts
// 1) 已过期 PENDING 订单 -> ORDER_EXPIRED，且 alipay 未被调用、支付流水未写入（Review Focus 5）
// 2) 非 PENDING（如 CLOSED）-> ORDER_STATUS_INVALID，且 alipay 未被调用
// 3) 正常 PENDING -> 先 ensureInitRecord({ orderNo, amountCents })，再返回 { payUrl: alipay 返回值 }
```

过期用例断言示例：

```ts
const error = await service.createPagePay('u1', 'TL1').catch((caught: unknown) => caught)

expect(error).toBeInstanceOf(BusinessException)
expect((error as BusinessException).code).toBe(ErrorCode.OrderExpired)
expect(alipay.createPagePayUrl).not.toHaveBeenCalled()
expect(repository.ensureInitRecord).not.toHaveBeenCalled()
```

替身约定：`OrdersService` 替身 `{ getOwnedOrder: vi.fn() }` 返回 `{ order: { orderNo, amountCents, status, expiredAt, productNameKey, userId }, ... }`；`expiredAt` 用 `new Date(Date.now() - 60_000)` 构造过期；`PaymentsRepository` 替身 `{ ensureInitRecord: vi.fn() }`；`AlipayService` 替身 `{ createPagePayUrl: vi.fn(() => 'https://pay.example.com/x') }`。实例化按构造函数顺序：`new PaymentsService(ordersService, paymentsRepository, alipayService)`。

- [ ] **Step 7: 运行测试确认失败**

```bash
pnpm --filter @repo/server test test/payments.service.test.ts
```

Expected: FAIL，模块不存在。

- [ ] **Step 8: 实现支付仓储、服务、控制器与模块**

`payments.repository.ts`：

```ts
@Injectable()
export class PaymentsRepository {
  /** out_trade_no 唯一：重复发起支付时复用已有 INIT 流水，不报错。 */
  async ensureInitRecord(input: { orderNo: string; amountCents: number }): Promise<void>
}
```

实现：`insert(paymentRecords).values({ id: uuidv7(), orderNo, channel: 'ALIPAY_SANDBOX', outTradeNo: orderNo, amountCents, status: 'INIT' }).onConflictDoNothing()`。

`payments.service.ts`：

```ts
@Injectable()
export class PaymentsService {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly paymentsRepository: PaymentsRepository,
    private readonly alipayService: AlipayService,
  ) {}

  async createPagePay(userId: string, orderNo: string): Promise<PagePayResult>
}
```

判定顺序：先 `status !== 'PENDING'` 抛 `OrderStatusInvalid`（409）；再 `order.expiredAt.getTime() <= Date.now()` 抛 `OrderExpired`（409）；两者都不满足才 `paymentsRepository.ensureInitRecord({ orderNo, amountCents: order.amountCents })`，再 `alipayService.createPagePayUrl({ orderNo, amountCents: order.amountCents, subject: productNameKey })` 并返回 `{ payUrl }`。订单归属与存在性由 `ordersService.getOwnedOrder` 保证（不存在或他人订单直接 `ORDER_NOT_FOUND`）。`AlipayService` 抛错时包装为 `BusinessException(ErrorCode.PaymentInitFailed, MessageKey.PaymentInitFailed, { orderNo }, 502)`。

`payments.controller.ts`：`@Controller('payments')` + `@UseGuards(SessionGuard)`；`@Post('alipay/page-pay')` + `@Body(new ZodValidationPipe(pagePayRequestSchema))`。

`payments.module.ts`：`imports: [OrdersModule]`；`providers: [PaymentsRepository, PaymentsService, AlipayService, SessionGuard, { provide: ALIPAY_OPTIONS, inject: [ConfigService], useFactory: (config: ConfigService) => ({ ... 从 config 读取 6 个 ALIPAY_* }) }]`；`app.module.ts` 导入 `PaymentsModule`。

- [ ] **Step 9: 扩展环境变量**

`env.ts` 增补（全部必填，缺失阻断启动）：

```ts
ALIPAY_APP_ID: z.string().min(1),
ALIPAY_GATEWAY: z.url(),
ALIPAY_PRIVATE_KEY: z.string().min(1),
ALIPAY_PUBLIC_KEY: z.string().min(1),
ALIPAY_NOTIFY_URL: z.url(),
ALIPAY_RETURN_URL: z.url(),
```

`.env.example` 追加对应占位值（`ALIPAY_GATEWAY=https://openapi-sandbox.dl.alipaydev.com/gateway.do`、`ALIPAY_RETURN_URL=http://localhost:5173/checkout/result`），并注明密钥中的换行用 `\n` 转义书写；同步更新 `apps/server/test/setup.ts`。

- [ ] **Step 10: 运行测试与类型检查**

```bash
pnpm --filter @repo/server test
pnpm --filter @repo/server typecheck
```

Expected: 全绿。

- [ ] **Step 11: 提交**

```bash
git add apps/server .env.example
git commit -m "feat(server): 接入支付宝电脑网站支付与支付流水"
```

---

### Task 6: Socket.IO 支付事件网关

**Files:**

- Create: `apps/server/src/modules/realtime/payment.gateway.ts`
- Create: `apps/server/src/modules/realtime/realtime.module.ts`
- Create: `apps/server/test/payment.gateway.test.ts`
- Modify: `apps/server/src/app.module.ts`

**Interfaces:**

- Consumes: `AuthService.getSession`、`env.CORS_ORIGINS`（`@WebSocketGateway` 装饰器在类定义期求值，无法 DI 注入 `ConfigService`，此处读取已用 zod 校验过的 `env` 常量，属于对「只用 ConfigService」规则的唯一显式例外）
- Produces:
  - `userRoom(userId: string): string`（`user:{userId}`）
  - `PAYMENT_SUCCESS_EVENT = 'payment.success'`
  - `PaymentGateway.handleConnection(socket): Promise<void>`
  - `PaymentGateway.emitPaymentSuccess(userId: string, orderNo: string): void`（供 Phase 3 回调调用）

- [ ] **Step 1: 安装实时依赖**

```bash
pnpm --filter @repo/server add @nestjs/websockets@12.6.3 @nestjs/platform-socket.io@12.6.3 socket.io@4.8.4
```

- [ ] **Step 2: 写网关的失败测试**

`apps/server/test/payment.gateway.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest'
import {
  PAYMENT_SUCCESS_EVENT,
  PaymentGateway,
  userRoom,
} from '../src/modules/realtime/payment.gateway.js'
import type { AuthService } from '../src/modules/auth/auth.service.js'

function fakeSocket() {
  return { handshake: { headers: {} }, join: vi.fn(), disconnect: vi.fn() }
}

describe('PaymentGateway', () => {
  it('握手无会话时断开连接', async () => {
    const socket = fakeSocket()
    const gateway = new PaymentGateway({ getSession: async () => null } as unknown as AuthService)

    await gateway.handleConnection(socket as never)

    expect(socket.disconnect).toHaveBeenCalled()
    expect(socket.join).not.toHaveBeenCalled()
  })

  it('握手有会话时加入 user:{id} 房间', async () => {
    const socket = fakeSocket()
    const gateway = new PaymentGateway({
      getSession: async () => ({ id: 'u1', email: 'u1@test.local' }),
    } as unknown as AuthService)

    await gateway.handleConnection(socket as never)

    expect(socket.join).toHaveBeenCalledWith(userRoom('u1'))
  })

  it('emitPaymentSuccess 向用户房间推送 orderNo', () => {
    const gateway = new PaymentGateway({ getSession: async () => null } as unknown as AuthService)
    const emit = vi.fn()
    const to = vi.fn(() => ({ emit }))
    ;(gateway as unknown as { server: unknown }).server = { to }

    gateway.emitPaymentSuccess('u1', 'TL20261213173005000123')

    expect(to).toHaveBeenCalledWith('user:u1')
    expect(emit).toHaveBeenCalledWith(PAYMENT_SUCCESS_EVENT, {
      orderNo: 'TL20261213173005000123',
    })
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

```bash
pnpm --filter @repo/server test test/payment.gateway.test.ts
```

Expected: FAIL，模块不存在。

- [ ] **Step 4: 实现网关与模块**

`payment.gateway.ts` 要点：`@WebSocketGateway({ cors: { origin: env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS : true, credentials: true } })`；`@WebSocketServer() server!: Server`；`handleConnection` 用 `fromNodeHeaders(socket.handshake.headers)` 调 `authService.getSession`，无会话 `socket.disconnect(true)`，有则 `socket.join(userRoom(user.id))`；`emitPaymentSuccess` 用 `server.to(userRoom(userId)).emit(PAYMENT_SUCCESS_EVENT, { orderNo })`。

`realtime.module.ts`：`providers/exports: [PaymentGateway]`；`app.module.ts` 导入 `RealtimeModule`。

- [ ] **Step 5: 运行测试与启动验证**

```bash
pnpm --filter @repo/server test
pnpm --filter @repo/server build
pnpm --filter @repo/server start
```

Expected: 测试全绿；启动日志无 websocket 适配器报错，`/socket.io/?EIO=4&transport=polling` 返回握手包（可用 `curl -s 'http://localhost:3000/socket.io/?EIO=4&transport=polling'` 验证，未登录时随后会被断开，属预期）。

- [ ] **Step 6: 提交**

```bash
git add apps/server
git commit -m "feat(server): 新增 Socket.IO 支付事件网关"
```

---

### Task 7: 前端请求层扩展、登录客户端与商城页

**Files:**

- Modify: `apps/web/src/lib/api-client.ts`（导出 `apiBaseUrl`，新增 `apiGet`/`apiPost`）
- Create: `apps/web/src/lib/auth-client.ts`
- Create: `apps/web/src/features/catalog/api.ts`
- Create: `apps/web/src/features/catalog/product-grid.tsx`
- Modify: `apps/web/src/routes/index.tsx`
- Modify: `apps/web/src/routes/__root.tsx`（顶部导航，显示登录状态）
- Modify: `apps/web/src/i18n/locales/zh-CN.ts`、`apps/web/src/i18n/locales/en-US.ts`
- Modify: `apps/web/package.json`（新增 `better-auth@1.7.30`）
- Test: `apps/web/test/api-client.test.ts`（追加用例）

**Interfaces:**

- Consumes: `ProductDto`、`useQuery`、`authClient`
- Produces:
  - `apiGet<T>(path: string): Promise<T>`、`apiPost<T>(path: string, json?: unknown): Promise<T>`
  - `authClient`（`better-auth/react` 创建，`baseURL` 为 `${apiBaseUrl}/auth`）
  - `useProducts()`、`ProductGrid`
  - 商城首页 `/`

- [ ] **Step 1: 安装 better-auth 客户端**

```bash
pnpm --filter @repo/web add better-auth@1.7.30
```

- [ ] **Step 2: 写请求封装的失败测试**

在 `apps/web/test/api-client.test.ts` 追加：

```ts
describe('apiGet / apiPost', () => {
  it('apiGet 解包信封直接返回 data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              code: ErrorCode.Success,
              messageKey: 'common.ok',
              message: 'ok',
              data: [{ id: 'p1' }],
              timestamp: 1,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      ),
    )

    await expect(apiGet<{ id: string }[]>('products')).resolves.toEqual([{ id: 'p1' }])
  })

  it('apiPost 业务失败时抛 ApiError 且携带 messageKey', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              code: ErrorCode.ProductNotFound,
              messageKey: 'product.error.not_found',
              message: '商品不存在',
              data: null,
              timestamp: 1,
            }),
            { status: 404, headers: { 'content-type': 'application/json' } },
          ),
      ),
    )

    await expect(apiPost('orders', { productId: 'p1' })).rejects.toBeInstanceOf(ApiError)
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

```bash
pnpm --filter @repo/web test
```

Expected: FAIL，`apiGet`/`apiPost` 未导出。

- [ ] **Step 4: 扩展 `api-client.ts`**

`export const apiBaseUrl` 保留原名并导出；新增：

```ts
export async function apiGet<T>(path: string): Promise<T>
export async function apiPost<T>(path: string, json?: unknown): Promise<T>
```

两者都用 `api.get(path).json<ApiResponse<T>>()` / `api.post(path, { json }).json<ApiResponse<T>>()` 后交给 `unwrapEnvelope` 取 `data`；`afterResponse` 已负责非 2xx 抛 `ApiError`。

- [ ] **Step 5: 运行测试确认通过**

```bash
pnpm --filter @repo/web test
```

Expected: PASS。

- [ ] **Step 6: 新增 authClient 与商品查询**

`lib/auth-client.ts`：

```ts
import { createAuthClient } from 'better-auth/react'
import { apiBaseUrl } from './api-client'

export const authClient = createAuthClient({ baseURL: `${apiBaseUrl}/auth` })
```

`features/catalog/api.ts`：

```ts
export const productsQueryKey = ['products'] as const
export function useProducts(): UseQueryResult<ProductDto[]>
```

`useProducts` 用 `useQuery({ queryKey: productsQueryKey, queryFn: () => apiGet<ProductDto[]>('products') })`。

- [ ] **Step 7: 改写首页为商品目录**

`routes/index.tsx` 用 `useProducts()` 渲染 `ProductGrid`：每张卡片显示 `t(product.nameKey)`、`¥{centsToYuan(product.priceCents)}`（直接复用 `@repo/shared`，禁止前端自算）、类型徽标与「立即购买」按钮（按钮回调留空 `onBuy`，Task 8 接入）。加载态与错误态用 `sonner` 提示 `error.message`。

i18n 补充：`products.point_pack_1000.name` = `算力点卡 · 1000 积分` / `Point Pack · 1000 Credits`；`products.subscription_30d.name` = `订阅会员 · 30 天` / `Subscription · 30 Days`；以及 `catalog.title`、`catalog.buy`、`common.loading`、`nav.login`、`nav.logout`。

`routes/__root.tsx` 顶部加导航：左侧 TokenLedger、右侧 `authClient.useSession()` 决定的登录/退出按钮；退出调用 `authClient.signOut()` 后 `router.invalidate()`。

- [ ] **Step 8: 验证页面**

```bash
pnpm --filter @repo/web typecheck
pnpm --filter @repo/web dev
```

Expected：访问 `http://localhost:5173/` 看到两张商品卡片，价格分别为 `¥10.00` 与 `¥30.00`；刷新后仍正常（SPA 回退）。

- [ ] **Step 9: 提交**

```bash
git add apps/web
git commit -m "feat(web): 新增请求封装、认证客户端与商城页"
```

---

### Task 8: 登录页、下单与收银台弹窗

**Files:**

- Create: `apps/web/src/routes/login.tsx`
- Create: `apps/web/src/features/orders/api.ts`
- Create: `apps/web/src/features/orders/order-status.ts`
- Create: `apps/web/src/features/payments/api.ts`
- Create: `apps/web/src/features/checkout/cashier-dialog.tsx`
- Create: `apps/web/src/routes/checkout/result.tsx`
- Modify: `apps/web/src/routes/index.tsx`（接入购买回调）
- Modify: `apps/web/src/i18n/locales/zh-CN.ts`、`apps/web/src/i18n/locales/en-US.ts`
- Create: `apps/web/test/order-status.test.ts`

**Interfaces:**

- Consumes: `apiGet`/`apiPost`、`authClient`、`ProductDto`、`OrderDto`、`PagePayResult`
- Produces:
  - `createOrder(input: CreateOrderInput): Promise<OrderDto>`（`POST orders`）
  - `getOrder(orderNo: string): Promise<OrderDto>`（`GET orders/:orderNo`）
  - `createPagePay(orderNo: string): Promise<PagePayResult>`（`POST payments/alipay/page-pay`）
  - `isPayable(status: OrderStatus): boolean`、`orderStatusMessageKey(status: OrderStatus): string`
  - `CashierDialog`、`/login`、`/checkout/result`

- [ ] **Step 1: 写订单状态的失败测试**

`apps/web/test/order-status.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { isPayable, orderStatusMessageKey } from '../src/features/orders/order-status'

describe('order-status', () => {
  it('只有 PENDING 可支付', () => {
    expect(isPayable('PENDING')).toBe(true)
    for (const status of ['PAYING', 'PAID', 'CLOSED', 'REFUNDED', 'PARTIALLY_REFUNDED'] as const) {
      expect(isPayable(status)).toBe(false)
    }
  })
  it('状态映射到 i18n Key', () => {
    expect(orderStatusMessageKey('PAID')).toBe('order.status.PAID')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

```bash
pnpm --filter @repo/web test test/order-status.test.ts
```

Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `order-status.ts`、订单与支付 API**

`order-status.ts`：

```ts
export function isPayable(status: OrderStatus): boolean
export function orderStatusMessageKey(status: OrderStatus): `order.status.${OrderStatus}`
```

`features/orders/api.ts`：`createOrder` 调 `apiPost<OrderDto>('orders', input)`；`getOrder` 调 `apiGet<OrderDto>(\`orders/${orderNo}\`)`；导出 `orderQueryKey(orderNo)`。

`features/payments/api.ts`：`createPagePay(orderNo)` 调 `apiPost<PagePayResult>('payments/alipay/page-pay', { orderNo })`。

- [ ] **Step 4: 运行测试确认通过**

```bash
pnpm --filter @repo/web test test/order-status.test.ts
```

Expected: PASS。

- [ ] **Step 5: 实现登录页**

`routes/login.tsx`：`validateSearch` 用普通函数（不引入 `@tanstack/zod-adapter`）：

```ts
validateSearch: (search: Record<string, unknown>) => ({
  next: typeof search.next === 'string' ? search.next : undefined,
})
```

表单不引入 `react-hook-form`（当前未安装，遵循按需原则），直接用受控 `useState` 的 email/password。登录调 `authClient.signIn.email({ email, password })`，注册调 `authClient.signUp.email({ email, password, name: email })`；成功（`data` 非空且无 `error`）后 `router.navigate({ to: search.next ?? '/' })`，失败用 `toast.error(error.message)`。

- [ ] **Step 6: 实现收银台弹窗**

`features/checkout/cashier-dialog.tsx`：props `{ order: OrderDto; payUrl: string; open: boolean; onOpenChange: (open: boolean) => void }`；展示订单号、`¥{centsToYuan(order.amountCents)}`、状态文案；提供「打开支付宝收银台」链接（`<a href={payUrl} target="_blank" rel="noreferrer">`）；`PENDING` 时显示等待提示与倒计时（`expiredAt` 与当前时间差，`setInterval` 每秒刷新，卸载清理）；Task 9 再接入 Socket 事件。

`routes/index.tsx` 的购买回调：

```ts
async function handleBuy(product: ProductDto): Promise<void>
```

逻辑：组件顶层 `const { data: session } = authClient.useSession()`（hooks 只能在顶层调用），`handleBuy` 内读 `session`；无 session 时 `router.navigate({ to: '/login', search: { next: '/' } })`；有则 `createOrder({ productId: product.id })` → `createPagePay(order.orderNo)` → `window.open(payUrl, '_blank', 'noopener')` → 打开 `CashierDialog`；任一步失败 `toast.error(error.message)`（`ApiError` 自带后端翻译文案）。

- [ ] **Step 7: 实现支付结果页**

`routes/checkout/result.tsx`：`validateSearch` 取 `out_trade_no`（支付宝回跳参数名）；有单号时用 `useQuery` 调 `getOrder`，展示状态文案与金额，提供「返回商城」链接；无单号时提示缺少订单号。此页必须支持深链直接刷新。

- [ ] **Step 8: 验证**

```bash
pnpm --filter @repo/web typecheck
pnpm --filter @repo/web dev
```

Expected：`/login` 可注册/登录并跳回商城；登录后点「立即购买」新开标签页到支付宝沙箱收银台，主窗口弹出收银台弹窗；直接刷新 `http://localhost:5173/checkout/result?out_trade_no=xxx` 仍返回 SPA 页面。

- [ ] **Step 9: 提交**

```bash
git add apps/web
git commit -m "feat(web): 新增登录页、下单流程与收银台弹窗"
```

---

### Task 9: 前端实时订阅与端到端回归

**Files:**

- Create: `apps/web/src/features/realtime/payment-socket.ts`
- Create: `apps/web/src/features/realtime/use-payment-success.ts`
- Modify: `apps/web/src/features/checkout/cashier-dialog.tsx`（接入订阅）
- Modify: `apps/web/package.json`（新增 `socket.io-client@4.8.4`）
- Create: `apps/web/test/payment-socket.test.ts`

**Interfaces:**

- Consumes: `apiBaseUrl`、`PAYMENT_SUCCESS_EVENT` 语义（`'payment.success'`，与 Task 6 一致）
- Produces:
  - `PAYMENT_SUCCESS_EVENT`
  - `createPaymentSocket(): Socket`（`io(origin, { withCredentials: true })`，origin 由 `new URL(apiBaseUrl).origin` 得出）
  - `usePaymentSuccess(orderNo: string | null, onSuccess: () => void): void`

- [ ] **Step 1: 安装 socket.io-client**

```bash
pnpm --filter @repo/web add socket.io-client@4.8.4
```

- [ ] **Step 2: 写实时订阅的失败测试**

`apps/web/test/payment-socket.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest'

const on = vi.fn()
const disconnect = vi.fn()
const io = vi.fn(() => ({ on, disconnect }))
vi.mock('socket.io-client', () => ({ io }))

describe('createPaymentSocket', () => {
  beforeEach(() => {
    on.mockClear()
    disconnect.mockClear()
    io.mockClear()
  })

  it('带 Cookie 连接 API 源并支持断开', async () => {
    const { createPaymentSocket } = await import('../src/features/realtime/payment-socket')
    const socket = createPaymentSocket()

    expect(io).toHaveBeenCalledWith('http://localhost:3000', { withCredentials: true })
    socket.disconnect()
    expect(disconnect).toHaveBeenCalled()
  })
})
```

（`VITE_API_BASE_URL` 未设置时 `apiBaseUrl` 回退 `http://localhost:3000/api`，故 origin 为 `http://localhost:3000`；若测试环境注入了该变量，按注入值断言，保持实现与断言一致。）

- [ ] **Step 3: 运行测试确认失败**

```bash
pnpm --filter @repo/web test test/payment-socket.test.ts
```

Expected: FAIL，模块不存在。

- [ ] **Step 4: 实现 socket 工厂与 hook**

`payment-socket.ts`：

```ts
export const PAYMENT_SUCCESS_EVENT = 'payment.success'
export function createPaymentSocket(): Socket
```

`use-payment-success.ts`：`orderNo` 为空则不连接；连接后在 `PAYMENT_SUCCESS_EVENT` 收到 `{ orderNo }` 且与当前单号一致时调用 `onSuccess`；effect cleanup 中 `socket.disconnect()`。

- [ ] **Step 5: 运行测试确认通过**

```bash
pnpm --filter @repo/web test test/payment-socket.test.ts
```

Expected: PASS。

- [ ] **Step 6: 接入收银台弹窗**

`cashier-dialog.tsx` 内调用 `usePaymentSuccess(order.orderNo, () => { toast.success(t('cashier.success')); onOpenChange(false) })`；补充 i18n Key `cashier.*`（标题、订单号、应付金额、打开收银台、等待支付、支付成功、订单过期）。

- [ ] **Step 7: 全量回归**

```bash
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

Expected：四个包测试全绿；typecheck 0 错误；biome 无告警；`apps/web` 与 `apps/server` 构建成功。

- [ ] **Step 8: 端到端手工验收（需真实沙箱密钥）**

1. `pnpm --filter @repo/db db:seed` → 商城显示 2 个商品。
2. 注册新用户 → 购买 10 元点卡 → 支付宝沙箱扫码/账号支付。
3. 回跳 `/checkout/result?out_trade_no=...` 能查到订单且状态为 `PENDING`（Phase 2 尚无回调，`PAID` 属 Phase 3 验收）。
4. 未登录直接 `curl -X POST /api/orders` 返回 401 信封；过期订单发起支付返回 `ORDER_EXPIRED`。

- [ ] **Step 9: 提交**

```bash
git add apps/web
git commit -m "feat(web): 接入 Socket.IO 支付事件订阅"
```
