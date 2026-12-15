# TokenLedger Phase 3 异步回调、复式账本与 BullMQ 异步任务实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: 使用 executing-plans 逐任务实现本计划。步骤用 `- [ ]` 跟踪。

**Goal:** 打通「支付宝异步回调 → RSA2 验签 → Redis 锁 → 数据库事务幂等入账」的资金闭环，交付钱包余额与 Prompt Playground 扣减接口，并用 BullMQ 实现主动查单补偿与 15 分钟超时关单。

**Architecture:** 契约先行：`@repo/shared` 新增钱包 / Playground DTO 与错误码；`apps/server` 扩展 `AlipayService` 的查单、关单与回调验签能力，在 `PaymentsRepository` 用 `SELECT ... FOR UPDATE` + 唯一索引完成订单状态流转与钱包入账，`PaymentNotifyService` 负责验签、分布式锁与失败重试语义；`WalletModule` 用单条原子 `UPDATE` 保证并发扣减不为负；`QueueModule` 只生产延时任务，`JobsModule` 独立消费，避免与 `PaymentsModule` 成环；前端新增钱包页与并发测试台。

**Tech Stack:** NestJS 12.6.3（NodeAdapter）、Drizzle ORM 1.0.0-rc.6、alipay-sdk 4.14.0、ioredis 6.1.1、bullmq 6.7.14、socket.io 4.8.4、zod 4.6.7、big.js 7.0.1、dayjs 1.11.23、uuidv7 1.2.1、React 19.3.1 + TanStack Router/Query + ky 2.3.0。

**Spec:** `PROJECT_SPEC.md`（§3.2 orders、§3.3 payment_records、§3.5 wallets、§3.6 wallet_transactions、§4 不变量、§5 Phase 3）。

## Global Constraints

- Node `>=22.12`；`packageManager: pnpm@12.29.0`；只用 pnpm，禁止 npm/yarn。
- 依赖写精确版本，禁止 `^`/`latest`：新增 `bullmq@6.7.14`；`alipay-sdk@4.14.0`、`ioredis@6.1.1`、`uuidv7@1.2.1`、`big.js@7.0.1`、`dayjs@1.11.23` 已在用。
- 按需安装：本 Phase 只安装 `bullmq`，不预装 Phase 4 的依赖。
- 所有金额是「分」整数（`BIGINT`）；元/分换算只能用 `yuanToCents` / `centsToYuan`（`@repo/shared`），禁止任何原生浮点运算。
- 钱包积分是整数；余额加减在数据库内用原子 SQL 完成，JS 侧计算（如 `balanceBefore`）用 `big.js`，禁止裸 `+ - * /`。
- 时间一律 UTC 存库；对外 DTO 用 ISO 字符串（`Date.prototype.toISOString()`）。
- 所有 HTTP 响应必须经全局信封（`code`/`messageKey`/`message`/`data`/`timestamp`）；**唯一例外**是支付宝回调 `/api/payments/alipay/notify`，必须返回纯文本 `success` / `failure`。
- 业务错误必须 `throw new BusinessException(ErrorCode.X, MessageKey.X, params?, HttpStatus.Y)`；Service 中禁止硬编码中英文文案，新增 Key 必须同步 `apps/server/src/common/i18n/messages.ts` 的 zh-CN 与 en-US。
- shared / db / server 均为 ESM（`type: module`），相对导入必须带 `.js` 后缀；`apps/web` 用 Vite 解析，不带后缀。
- TypeScript `strict: true`、禁止 `any`；只允许 Biome，禁止 ESLint/Prettier。
- 服务端单元测试用 vitest 直接 `new` 类并传入替身，**不使用** `@nestjs/testing`；需要真实行锁 / 唯一约束 / Redis 的用例放 `test/integration`，用独立的 `test:integration` 命令运行。
- 每个任务结束单独提交，Conventional Commits，scope 取包名（`shared`/`server`/`web`）。

## Review Focus

1. 同一 `out_trade_no` 并发 10 次回调只发放一次积分，且 `wallet_transactions` 只有 1 条 `RECHARGE` → Task 3 `payments.service.test.ts` + Task 7 并发回调用例。
2. 回调 `total_amount` 与订单 `amount_cents` 不一致时必须拒绝且账本零变化（含事务回滚）→ Task 3 服务用例 + Task 7 金额不一致用例。
3. 订单已 `CLOSED` 后收到延迟支付成功回调，必须保持 `CLOSED`、不发积分、记录告警 → Task 3 状态机用例 + Task 7 顺序错乱用例。
4. 并发扣减时余额绝不为负，成功次数 = `floor(balance / points)` → Task 5 服务用例 + Task 7 并发扣减用例。
5. Webhook 漏接时主动查单补偿必须与 notify 共用同一幂等入账逻辑，重复查单不重复入账 → Task 6 处理器用例 + Task 7 查单补偿用例。

---

### Task 1: 共享契约（钱包 / Playground DTO、错误码与翻译）

**Files:**

- Create: `packages/shared/src/schemas/wallet.ts`
- Create: `packages/shared/src/schemas/playground.ts`
- Create: `packages/shared/test/wallet-playground.test.ts`
- Modify: `packages/shared/src/errors/error-codes.ts`
- Modify: `packages/shared/src/errors/message-keys.ts`
- Modify: `packages/shared/src/index.ts`
- Modify: `apps/server/src/common/i18n/messages.ts`

**Interfaces:**

- Consumes: 无
- Produces:
  - `walletSchema`、`WalletDto`（`{ balance: number; subscriptionExpiresAt: string | null }`）
  - `consumePointsSchema`、`ConsumePointsInput`（`{ points: number }`）
  - `consumePointsResultSchema`、`ConsumePointsResult`（`{ balance: number; chargedPoints: number }`）
  - `playgroundRequestSchema`、`PlaygroundRequest`（`{ prompt: string; points: number }`）
  - `playgroundResultSchema`、`PlaygroundResult`（`{ replyKey: string; balance: number; chargedPoints: number }`）
  - `ErrorCode.InsufficientBalance | PaymentAmountMismatch | PaymentAppIdMismatch | PaymentSignInvalid | PaymentStatusNotPayable`
  - 对应 `MessageKey`：`wallet.error.insufficient_balance`、`payment.error.amount_mismatch`、`payment.error.app_id_mismatch`、`payment.error.sign_invalid`、`payment.error.status_not_payable`

- [ ] **Step 1: 写 DTO 校验的失败测试**

`packages/shared/test/wallet-playground.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { playgroundRequestSchema } from '../src/schemas/playground.js'
import { consumePointsSchema, walletSchema } from '../src/schemas/wallet.js'

describe('wallet schemas', () => {
  it('余额允许 0，负数被拒绝', () => {
    expect(walletSchema.safeParse({ balance: 0, subscriptionExpiresAt: null }).success).toBe(true)
    expect(walletSchema.safeParse({ balance: -1, subscriptionExpiresAt: null }).success).toBe(false)
  })
  it('扣减点数必须是正整数且不超过 1_000_000', () => {
    expect(consumePointsSchema.safeParse({ points: 10 }).success).toBe(true)
    expect(consumePointsSchema.safeParse({ points: 0 }).success).toBe(false)
    expect(consumePointsSchema.safeParse({ points: 1_000_001 }).success).toBe(false)
  })
})

describe('playground schema', () => {
  it('prompt 不能为空，points 必须为正整数', () => {
    expect(playgroundRequestSchema.safeParse({ prompt: 'hi', points: 10 }).success).toBe(true)
    expect(playgroundRequestSchema.safeParse({ prompt: '', points: 10 }).success).toBe(false)
    expect(playgroundRequestSchema.safeParse({ prompt: 'hi', points: 0 }).success).toBe(false)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

```bash
pnpm --filter @repo/shared test test/wallet-playground.test.ts
```

Expected: FAIL，`Cannot find module '../src/schemas/wallet.js'`。

- [ ] **Step 3: 实现两个 schema 文件**

`schemas/wallet.ts`：

```ts
import { z } from 'zod'

export const walletSchema = z.object({
  balance: z.number().int().nonnegative(),
  subscriptionExpiresAt: z.string().nullable(),
})
export type WalletDto = z.infer<typeof walletSchema>

export const consumePointsSchema = z.object({ points: z.number().int().positive().max(1_000_000) })
export type ConsumePointsInput = z.infer<typeof consumePointsSchema>

export const consumePointsResultSchema = z.object({
  balance: z.number().int().nonnegative(),
  chargedPoints: z.number().int().positive(),
})
export type ConsumePointsResult = z.infer<typeof consumePointsResultSchema>
```

`schemas/playground.ts`：

```ts
import { z } from 'zod'

export const playgroundRequestSchema = z.object({
  prompt: z.string().min(1).max(2000),
  points: z.number().int().positive().max(1_000_000),
})
export type PlaygroundRequest = z.infer<typeof playgroundRequestSchema>

export const playgroundResultSchema = z.object({
  // 模拟回复的 i18n Key，由前端按当前语言渲染，后端不硬编码文案
  replyKey: z.string(),
  balance: z.number().int().nonnegative(),
  chargedPoints: z.number().int().positive(),
})
export type PlaygroundResult = z.infer<typeof playgroundResultSchema>
```

- [ ] **Step 4: 运行测试确认通过**

```bash
pnpm --filter @repo/shared test test/wallet-playground.test.ts
```

Expected: PASS。

- [ ] **Step 5: 扩展错误码与翻译 Key**

`error-codes.ts` 增加：`InsufficientBalance: 'INSUFFICIENT_BALANCE'`、`PaymentAmountMismatch: 'PAYMENT_AMOUNT_MISMATCH'`、`PaymentAppIdMismatch: 'PAYMENT_APP_ID_MISMATCH'`、`PaymentSignInvalid: 'PAYMENT_SIGN_INVALID'`、`PaymentStatusNotPayable: 'PAYMENT_STATUS_NOT_PAYABLE'`。

`message-keys.ts` 增加同名映射：`InsufficientBalance: 'wallet.error.insufficient_balance'`、`PaymentAmountMismatch: 'payment.error.amount_mismatch'`、`PaymentAppIdMismatch: 'payment.error.app_id_mismatch'`、`PaymentSignInvalid: 'payment.error.sign_invalid'`、`PaymentStatusNotPayable: 'payment.error.status_not_payable'`。

`src/index.ts` 追加导出 `./schemas/playground.js`、`./schemas/wallet.js`。

`apps/server/src/common/i18n/messages.ts` 补 5 个 Key 的 zh-CN / en-US 文案：

| Key                                 | zh-CN                    | en-US                                          |
| ----------------------------------- | ------------------------ | ---------------------------------------------- |
| `wallet.error.insufficient_balance` | 算力积分余额不足         | Insufficient credit balance                    |
| `payment.error.amount_mismatch`     | 回调金额与订单金额不一致 | The notified amount does not match the order   |
| `payment.error.app_id_mismatch`     | 回调应用标识不匹配       | The notified app id does not match             |
| `payment.error.sign_invalid`        | 回调签名校验失败         | Invalid notify signature                       |
| `payment.error.status_not_payable`  | 订单当前状态不可支付     | The order is not payable in its current status |

- [ ] **Step 6: 构建与验证**

```bash
pnpm --filter @repo/shared test
pnpm --filter @repo/shared build
pnpm --filter @repo/shared typecheck
pnpm --filter @repo/server typecheck
```

Expected: 测试全绿，构建与类型检查 0 错误。

- [ ] **Step 7: 提交**

```bash
git add packages/shared apps/server/src/common/i18n/messages.ts
git commit -m "feat(shared): 新增钱包与 Playground 契约及账务错误码"
```

---

### Task 2: 支付宝渠道能力（主动查单、关单、回调验签）

**Files:**

- Modify: `apps/server/src/modules/payments/alipay.service.ts`
- Create: `apps/server/test/alipay.service.channel.test.ts`

**Interfaces:**

- Consumes: `AlipaySdk.exec`、`AlipaySdk.checkNotifySignV2`
- Produces:
  - `TradeQueryResult { code: string; msg: string; subCode?: string; tradeStatus?: string; tradeNo?: string; totalAmount?: string }`
  - `TradeCloseResult { code: string; msg: string; subCode?: string }`
  - `AlipayService.queryTrade(orderNo: string): Promise<TradeQueryResult>`
  - `AlipayService.closeTrade(orderNo: string): Promise<TradeCloseResult>`
  - `AlipayService.verifyNotifySign(rawParams: Record<string, string>): boolean`

- [ ] **Step 1: 写渠道能力的失败测试**

`apps/server/test/alipay.service.channel.test.ts`（mock SDK，不发真实网络请求）：

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest'

const exec = vi.fn()
const checkNotifySignV2 = vi.fn()
vi.mock('alipay-sdk', () => ({
  AlipaySdk: class {
    exec = exec
    checkNotifySignV2 = checkNotifySignV2
    pageExecute = vi.fn()
  },
}))

const { AlipayService } = await import('../src/modules/payments/alipay.service.js')

function makeService() {
  return new AlipayService({
    appId: 'app-1',
    gateway: 'https://example.com/gateway.do',
    privateKey: 'pk',
    publicKey: 'pub',
    notifyUrl: 'https://example.com/notify',
    returnUrl: 'https://example.com/result',
  })
}

describe('AlipayService.queryTrade', () => {
  beforeEach(() => exec.mockReset())

  it('调用 alipay.trade.query 并只返回白名单字段', async () => {
    exec.mockResolvedValue({
      code: '10000',
      msg: 'Success',
      tradeStatus: 'TRADE_SUCCESS',
      tradeNo: '2026121400001',
      totalAmount: '10.00',
      buyerLogonId: 'should-not-leak',
    })

    const result = await makeService().queryTrade('TL20261214000001')

    expect(exec).toHaveBeenCalledWith(
      'alipay.trade.query',
      { bizContent: { out_trade_no: 'TL20261214000001' } },
      { validateSign: true },
    )
    expect(result).toEqual({
      code: '10000',
      msg: 'Success',
      subCode: undefined,
      tradeStatus: 'TRADE_SUCCESS',
      tradeNo: '2026121400001',
      totalAmount: '10.00',
    })
  })
})

describe('AlipayService.closeTrade', () => {
  beforeEach(() => exec.mockReset())

  it('调用 alipay.trade.close 并返回 code/subCode', async () => {
    exec.mockResolvedValue({
      code: '40004',
      msg: 'Business Failed',
      subCode: 'ACQ.TRADE_NOT_EXIST',
    })

    const result = await makeService().closeTrade('TL20261214000001')

    expect(exec).toHaveBeenCalledWith(
      'alipay.trade.close',
      { bizContent: { out_trade_no: 'TL20261214000001' } },
      { validateSign: true },
    )
    expect(result).toEqual({
      code: '40004',
      msg: 'Business Failed',
      subCode: 'ACQ.TRADE_NOT_EXIST',
    })
  })
})

describe('AlipayService.verifyNotifySign', () => {
  it('委托 SDK 的 checkNotifySignV2 做原始报文验签', () => {
    checkNotifySignV2.mockReset()
    checkNotifySignV2.mockReturnValue(true)
    const raw = { out_trade_no: 'TL1', total_amount: '10.00', sign: 's' }

    expect(makeService().verifyNotifySign(raw)).toBe(true)
    expect(checkNotifySignV2).toHaveBeenCalledWith(raw)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

```bash
pnpm --filter @repo/server test test/alipay.service.channel.test.ts
```

Expected: FAIL，`queryTrade` 不存在。

- [ ] **Step 3: 扩展 `AlipayService`**

在 `alipay.service.ts` 顶部增加类型并追加三个方法（构造逻辑保持不动）：

```ts
export interface TradeQueryResult {
  code: string
  msg: string
  subCode?: string
  tradeStatus?: string
  tradeNo?: string
  totalAmount?: string
}

export interface TradeCloseResult {
  code: string
  msg: string
  subCode?: string
}

export class AlipayService {
  // ...已有 createPagePayUrl 保持不动

  /** 主动查单：用于 BullMQ 补偿与关单前二次确认，必须验签渠道响应。 */
  async queryTrade(orderNo: string): Promise<TradeQueryResult>

  /** 关闭渠道交易；调用方负责把 ACQ.TRADE_NOT_EXIST 视为已关闭。 */
  async closeTrade(orderNo: string): Promise<TradeCloseResult>

  /** 回调验签：使用原始（未 URL decode）表单值，对应 SDK 的 V2 语义。 */
  verifyNotifySign(rawParams: Record<string, string>): boolean
}
```

实现要点：

- `queryTrade` 调 `this.sdk.exec('alipay.trade.query', { bizContent: { out_trade_no: orderNo } }, { validateSign: true })`，**只**映射 `code/msg/subCode/tradeStatus/tradeNo/totalAmount` 六个字段，避免把渠道返回的其他字段带出边界。
- `closeTrade` 调 `this.sdk.exec('alipay.trade.close', { bizContent: { out_trade_no: orderNo } }, { validateSign: true })`，只映射 `code/msg/subCode`。
- `verifyNotifySign` 直接返回 `this.sdk.checkNotifySignV2(rawParams)`。
- SDK 默认 `camelcase: true`，`trade_status` / `total_amount` / `sub_code` 已是驼峰。

- [ ] **Step 4: 运行测试确认通过**

```bash
pnpm --filter @repo/server test test/alipay.service.channel.test.ts
pnpm --filter @repo/server test test/alipay.service.test.ts
pnpm --filter @repo/server typecheck
```

Expected: 新老支付宝用例全绿，类型检查 0 错误。

- [ ] **Step 5: 提交**

```bash
git add apps/server/src/modules/payments/alipay.service.ts apps/server/test/alipay.service.channel.test.ts
git commit -m "feat(server): 新增支付宝主动查单关单与回调验签能力"
```

---

### Task 3: 支付成功入账事务（复式账本、幂等与订阅）

**Files:**

- Modify: `apps/server/src/modules/payments/payments.repository.ts`
- Modify: `apps/server/src/modules/payments/payments.service.ts`
- Modify: `apps/server/src/modules/payments/payments.module.ts`（imports 增加 `RealtimeModule`）
- Modify: `apps/server/test/payments.service.test.ts`（构造函数补第 4 个参数）
- Create: `apps/server/test/payments.confirm.service.test.ts`

**Interfaces:**

- Consumes: `orders`、`products`、`wallets`、`walletTransactions`、`paymentRecords`、`db.transaction`、`PaymentGateway.emitPaymentSuccess`、`yuanToCents`
- Produces:
  - `PaidOrderInput { orderNo: string; tradeNo: string; totalAmountCents: number; rawNotifyPayload: Record<string, unknown> | null }`
  - `ConfirmPaidOutcome = { kind: 'credited'; userId: string; pointsGranted: number } | { kind: 'already_paid'; userId: string }`
  - `PaymentsRepository.findByOrderNo(orderNo): Promise<OrderEntity | null>`
  - `PaymentsRepository.applyPaidAndCredit(input: PaidOrderInput): Promise<ConfirmPaidOutcome>`
  - `PaymentsRepository.closePendingOrder(orderNo): Promise<{ kind: 'closed' } | { kind: 'not_pending' }>`
  - `PaymentsService.confirmPaid(input: PaidOrderInput): Promise<{ credited: boolean }>`
  - `PaymentsService.syncOrderWithChannel(orderNo): Promise<'ignored' | 'paid'>`
  - `PaymentsService.closeExpiredOrder(orderNo): Promise<void>`

- [ ] **Step 1: 写支付成功服务的失败测试**

`apps/server/test/payments.confirm.service.test.ts`（服务编排层，用仓储替身；真实事务由 Task 7 集成测试覆盖）：

```ts
import { ErrorCode } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import type { OrdersService } from '../src/modules/orders/orders.service.js'
import type { OrderEntity } from '../src/modules/orders/orders.repository.js'
import type { AlipayService } from '../src/modules/payments/alipay.service.js'
import type { PaymentsRepository } from '../src/modules/payments/payments.repository.js'
import { PaymentsService } from '../src/modules/payments/payments.service.js'
import type { PaymentGateway } from '../src/modules/realtime/payment.gateway.js'

const ORDER: OrderEntity = {
  id: '0192f4c2-0000-7000-8000-0000000000aa',
  orderNo: 'TL20261214000001',
  userId: 'u1',
  productId: '0192f4c2-0000-7000-8000-000000000001',
  amountCents: 1000,
  status: 'PENDING',
  expiredAt: new Date('2026-12-14T00:15:00.000Z'),
  paidAt: null,
  createdAt: new Date('2026-12-14T00:00:00.000Z'),
  updatedAt: new Date('2026-12-14T00:00:00.000Z'),
}

function fakeRepo(
  overrides: Partial<
    Record<'findByOrderNo' | 'applyPaidAndCredit' | 'closePendingOrder', unknown>
  > = {},
) {
  const findByOrderNo = vi.fn(async () => ORDER)
  const applyPaidAndCredit = vi.fn(async () => ({
    kind: 'credited',
    userId: 'u1',
    pointsGranted: 1000,
  }))
  const closePendingOrder = vi.fn(async () => ({ kind: 'closed' }))
  return {
    repository: {
      findByOrderNo,
      applyPaidAndCredit,
      closePendingOrder,
      ...overrides,
    } as unknown as PaymentsRepository,
    findByOrderNo,
    applyPaidAndCredit,
    closePendingOrder,
  }
}

function fakeAlipay(overrides: { query?: unknown; close?: unknown } = {}) {
  const queryTrade = vi.fn(
    overrides.query ??
      (async () => ({ code: '10000', msg: 'Success', tradeStatus: 'WAIT_BUYER_PAY' })),
  )
  const closeTrade = vi.fn(overrides.close ?? (async () => ({ code: '10000', msg: 'Success' })))
  return {
    alipay: { queryTrade, closeTrade, createPagePayUrl: vi.fn() } as unknown as AlipayService,
    queryTrade,
    closeTrade,
  }
}

function fakeGateway() {
  const emitPaymentSuccess = vi.fn()
  return { gateway: { emitPaymentSuccess } as unknown as PaymentGateway, emitPaymentSuccess }
}

/** confirmPaid / sync / close 不走下单链路，OrdersService 只作为构造占位。 */
function fakeOrders() {
  return { getOwnedOrder: vi.fn() } as unknown as OrdersService
}

describe('PaymentsService.confirmPaid', () => {
  it('首次入账后向用户房间推送支付成功', async () => {
    const { repository, applyPaidAndCredit } = fakeRepo()
    const { gateway, emitPaymentSuccess } = fakeGateway()
    const { alipay } = fakeAlipay()
    const service = new PaymentsService(fakeOrders(), repository, alipay, gateway)

    const result = await service.confirmPaid({
      orderNo: ORDER.orderNo,
      tradeNo: '2026121400001',
      totalAmountCents: 1000,
      rawNotifyPayload: { trade_status: 'TRADE_SUCCESS' },
    })

    expect(result).toEqual({ credited: true })
    expect(applyPaidAndCredit).toHaveBeenCalledWith({
      orderNo: ORDER.orderNo,
      tradeNo: '2026121400001',
      totalAmountCents: 1000,
      rawNotifyPayload: { trade_status: 'TRADE_SUCCESS' },
    })
    expect(emitPaymentSuccess).toHaveBeenCalledWith('u1', ORDER.orderNo)
  })

  it('重复回调（already_paid）不重复推送', async () => {
    const { repository } = fakeRepo({
      applyPaidAndCredit: vi.fn(async () => ({ kind: 'already_paid', userId: 'u1' })),
    })
    const { gateway, emitPaymentSuccess } = fakeGateway()
    const { alipay } = fakeAlipay()
    const service = new PaymentsService(fakeOrders(), repository, alipay, gateway)

    const result = await service.confirmPaid({
      orderNo: ORDER.orderNo,
      tradeNo: '2026121400001',
      totalAmountCents: 1000,
      rawNotifyPayload: null,
    })

    expect(result).toEqual({ credited: false })
    expect(emitPaymentSuccess).not.toHaveBeenCalled()
  })
})

describe('PaymentsService.syncOrderWithChannel', () => {
  it('订单已非 PENDING 时直接忽略，不查询渠道', async () => {
    const { repository, findByOrderNo } = fakeRepo()
    findByOrderNo.mockResolvedValueOnce({ ...ORDER, status: 'PAID' })
    const { alipay, queryTrade } = fakeAlipay()
    const { gateway } = fakeGateway()
    const service = new PaymentsService(fakeOrders(), repository, alipay, gateway)

    await expect(service.syncOrderWithChannel(ORDER.orderNo)).resolves.toBe('ignored')
    expect(queryTrade).not.toHaveBeenCalled()
  })

  it('渠道返回 TRADE_SUCCESS 时走同一 confirmPaid 逻辑', async () => {
    const { repository, applyPaidAndCredit } = fakeRepo()
    const { alipay, queryTrade } = fakeAlipay({
      query: async () => ({
        code: '10000',
        msg: 'Success',
        tradeStatus: 'TRADE_SUCCESS',
        tradeNo: 't1',
        totalAmount: '10.00',
      }),
    })
    const { gateway } = fakeGateway()
    const service = new PaymentsService(fakeOrders(), repository, alipay, gateway)

    await expect(service.syncOrderWithChannel(ORDER.orderNo)).resolves.toBe('paid')
    expect(queryTrade).toHaveBeenCalledWith(ORDER.orderNo)
    expect(applyPaidAndCredit).toHaveBeenCalledWith(
      expect.objectContaining({ orderNo: ORDER.orderNo, tradeNo: 't1', totalAmountCents: 1000 }),
    )
  })
})

describe('PaymentsService.closeExpiredOrder', () => {
  it('渠道已支付时转为入账，不再关单', async () => {
    const { repository, closePendingOrder } = fakeRepo()
    const { alipay, closeTrade } = fakeAlipay({
      query: async () => ({
        code: '10000',
        msg: 'Success',
        tradeStatus: 'TRADE_SUCCESS',
        tradeNo: 't1',
        totalAmount: '10.00',
      }),
    })
    const { gateway } = fakeGateway()
    const service = new PaymentsService(fakeOrders(), repository, alipay, gateway)

    await service.closeExpiredOrder(ORDER.orderNo)

    expect(closeTrade).not.toHaveBeenCalled()
    expect(closePendingOrder).not.toHaveBeenCalled()
  })

  it('渠道仍待支付时先关渠道再关本地订单', async () => {
    const { repository, closePendingOrder } = fakeRepo()
    const { alipay, closeTrade } = fakeAlipay()
    const { gateway } = fakeGateway()
    const service = new PaymentsService(fakeOrders(), repository, alipay, gateway)

    await service.closeExpiredOrder(ORDER.orderNo)

    expect(closeTrade).toHaveBeenCalledWith(ORDER.orderNo)
    expect(closePendingOrder).toHaveBeenCalledWith(ORDER.orderNo)
  })

  it('渠道返回 ACQ.TRADE_NOT_EXIST 视为已关闭，继续关本地订单', async () => {
    const { repository, closePendingOrder } = fakeRepo()
    const { alipay } = fakeAlipay({
      close: async () => ({
        code: '40004',
        msg: 'Business Failed',
        subCode: 'ACQ.TRADE_NOT_EXIST',
      }),
    })
    const { gateway } = fakeGateway()
    const service = new PaymentsService(fakeOrders(), repository, alipay, gateway)

    await service.closeExpiredOrder(ORDER.orderNo)

    expect(closePendingOrder).toHaveBeenCalledWith(ORDER.orderNo)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

```bash
pnpm --filter @repo/server test test/payments.confirm.service.test.ts
```

Expected: FAIL，`confirmPaid` / `syncOrderWithChannel` / `closeExpiredOrder` 不存在。

- [ ] **Step 3: 实现 `PaymentsRepository` 的事务方法**

在 `payments.repository.ts` 增加类型与方法：

```ts
export interface PaidOrderInput {
  orderNo: string
  tradeNo: string
  totalAmountCents: number
  rawNotifyPayload: Record<string, unknown> | null
}

export type ConfirmPaidOutcome =
  | { kind: 'credited'; userId: string; pointsGranted: number }
  | { kind: 'already_paid'; userId: string }

export class PaymentsRepository {
  async findByOrderNo(orderNo: string): Promise<OrderEntity | null>
  async applyPaidAndCredit(input: PaidOrderInput): Promise<ConfirmPaidOutcome>
  async closePendingOrder(orderNo: string): Promise<{ kind: 'closed' } | { kind: 'not_pending' }>
}
```

`applyPaidAndCredit` 的全部逻辑必须在一个 `db.transaction` 内，顺序固定（锁定顺序 order → wallet，避免死锁）：

1. `SELECT * FROM orders WHERE order_no = ? FOR UPDATE`；不存在抛 `BusinessException(ErrorCode.OrderNotFound, MessageKey.OrderNotFound, undefined, 404)`。
2. 校验 `order.amountCents !== input.totalAmountCents` → 抛 `PaymentAmountMismatch`（409）。此校验必须在锁内，防止 TOCTOU。
3. 查询 `products` 取 `type/pointsAmount/durationDays`；不存在抛 `ProductNotFound`。
4. 用 `paymentRecords.outTradeNo` 做 `insert ... onConflictDoUpdate` 写入 `status:'SUCCESS'`、`tradeNo`、`rawNotifyPayload`、`amountCents: order.amountCents`、`channel:'ALIPAY_SANDBOX'`，`id: uuidv7()`。
5. 若 `order.status === 'PAID'` → 返回 `{ kind: 'already_paid', userId }`（幂等短路，不再动钱包）。
6. 若 `order.status` 不是 `PENDING` / `PAYING` → 抛 `PaymentStatusNotPayable`（409）。`CLOSED` 的延迟成功回调走这里，事务回滚，账本零变化。
7. `INSERT INTO wallets (user_id) VALUES (?) ON CONFLICT DO NOTHING`，再 `SELECT ... FOR UPDATE` 拿到钱包行。
8. 计算积分：`POINT_PACK` 取 `product.pointsAmount`，`SUBSCRIPTION` 取 `0`；`balanceAfter = new Big(wallet.balance).plus(points).toNumber()`，`balanceBefore = wallet.balance`。
9. `SUBSCRIPTION` 时用 `dayjs(max(now, wallet.subscriptionExpiresAt ?? now)).add(product.durationDays, 'day').toDate()` 更新 `subscriptionExpiresAt`；其他类型保持原值。
10. 更新 `wallets`：`balance: balanceAfter`、`subscriptionExpiresAt`、`version: wallet.version + 1`。
11. 插入 `walletTransactions`：`id: uuidv7()`、`type:'RECHARGE'`、`amount: points`（订阅为 0，作为幂等回执与审计标记）、`balanceBefore`、`balanceAfter`、`refNo: order.orderNo`。数据库 `UNIQUE(user_id, type, ref_no)` 是最终兜底。
12. 更新 `orders`：`status:'PAID'`、`paidAt: now`。
13. 返回 `{ kind: 'credited', userId, pointsGranted: points }`。

`closePendingOrder` 同样在事务内：`SELECT ... FOR UPDATE` → 不存在或状态非 `PENDING` 返回 `{ kind: 'not_pending' }` → 更新订单 `CLOSED` → 把该订单 `INIT` 的支付流水更新为 `CLOSED` → 返回 `{ kind: 'closed' }`。

- [ ] **Step 4: 实现 `PaymentsService` 的确认、补偿与关单**

构造函数改为 4 个依赖，顺序固定：

```ts
constructor(
  private readonly ordersService: OrdersService,
  private readonly paymentsRepository: PaymentsRepository,
  private readonly alipayService: AlipayService,
  private readonly paymentGateway: PaymentGateway,
) {}
```

新增方法：

```ts
async confirmPaid(input: PaidOrderInput): Promise<{ credited: boolean }>

async syncOrderWithChannel(orderNo: string): Promise<'ignored' | 'paid'>

async closeExpiredOrder(orderNo: string): Promise<void>
```

- `confirmPaid`：`const outcome = await this.paymentsRepository.applyPaidAndCredit(input)`；`credited` 为 `true` 时调用 `this.paymentGateway.emitPaymentSuccess(outcome.userId, input.orderNo)`（事务提交后才推送）；返回 `{ credited }`。
- `syncOrderWithChannel`：先 `findByOrderNo`，缺失或 `status !== 'PENDING'` 返回 `'ignored'`；`queryTrade` 后仅当 `tradeStatus` 为 `TRADE_SUCCESS` 或 `TRADE_FINISHED` 时用 `yuanToCents(trade.totalAmount ?? '0')` 调 `confirmPaid` 并返回 `'paid'`，否则 `'ignored'`。
- `closeExpiredOrder`：先 `findByOrderNo`，缺失或非 `PENDING` 直接返回；`queryTrade`，若已支付则 `confirmPaid` 后返回；否则 `closeTrade`，仅当 `code !== '10000'` 且 `subCode !== 'ACQ.TRADE_NOT_EXIST'` 时抛 `PaymentInitFailed`（仅用于让 BullMQ 判定失败并重试，文案不会展示给用户），最后 `closePendingOrder(orderNo)`。
- 已有的 `createPagePay` 逻辑保持不变。

- [ ] **Step 5: 装配模块并更新既有测试**

`payments.module.ts` 的 `imports` 增加 `RealtimeModule`。

`apps/server/test/payments.service.test.ts` 中所有 `new PaymentsService(...)` 补第 4 个参数：`{ emitPaymentSuccess: vi.fn() } as unknown as PaymentGateway`。

- [ ] **Step 6: 运行测试与类型检查**

```bash
pnpm --filter @repo/server test test/payments.confirm.service.test.ts
pnpm --filter @repo/server test test/payments.service.test.ts
pnpm --filter @repo/server typecheck
```

Expected: 全绿，类型检查 0 错误。

- [ ] **Step 7: 提交**

```bash
git add apps/server/src/modules/payments apps/server/test/payments.service.test.ts apps/server/test/payments.confirm.service.test.ts
git commit -m "feat(server): 实现支付成功复式入账与幂等事务"
```

---

### Task 4: Redis 分布式锁与支付宝异步回调接口

**Files:**

- Create: `apps/server/src/modules/redis/redis-lock.service.ts`
- Modify: `apps/server/src/modules/redis/redis.module.ts`
- Create: `apps/server/src/common/middleware/form-body.middleware.ts`
- Modify: `apps/server/src/app.module.ts`（中间件链追加 `FormBodyMiddleware`）
- Create: `apps/server/src/modules/payments/payment-notify.service.ts`
- Create: `apps/server/src/modules/payments/payment-notify.controller.ts`
- Modify: `apps/server/src/modules/payments/payments.module.ts`
- Create: `apps/server/test/redis-lock.service.test.ts`
- Create: `apps/server/test/form-body.middleware.test.ts`
- Create: `apps/server/test/payment-notify.service.test.ts`

**Interfaces:**

- Consumes: `RedisService.getClient()`、`AlipayService.verifyNotifySign`、`PaymentsService.confirmPaid`、`yuanToCents`
- Produces:
  - `RedisLockService.acquireWithRetry(key, { ttlMs, attempts, intervalMs }): Promise<string | null>`
  - `RedisLockService.release(key, token): Promise<void>`
  - `formBodyMiddleware(req, res, next)`：把 `application/x-www-form-urlencoded` 解析为 `req.body`（已解码）与 `req.rawBody`（原始字符串）
  - `PaymentNotifyService.handle(rawBody: string, decodedBody: Record<string, string>): Promise<boolean>`
  - `POST /api/payments/alipay/notify` → 纯文本 `success` / `failure`

- [ ] **Step 1: 写锁与表单中间件的失败测试**

`apps/server/test/redis-lock.service.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest'
import type { RedisService } from '../src/modules/redis/redis.service.js'
import { RedisLockService } from '../src/modules/redis/redis-lock.service.js'

function fakeRedis(setResults: Array<'OK' | null>) {
  const set = vi.fn(async () => setResults.shift() ?? null)
  const evalScript = vi.fn(async () => 1)
  const service = { getClient: () => ({ set, eval: evalScript }) } as unknown as RedisService
  return { service, set, evalScript }
}

describe('RedisLockService', () => {
  it('SET NX 成功时返回 token，释放时用 Lua 比对 token', async () => {
    const { service, set, evalScript } = fakeRedis(['OK'])
    const lock = new RedisLockService(service)

    const token = await lock.acquireWithRetry('lock:payment:notify:TL1', {
      ttlMs: 30_000,
      attempts: 3,
      intervalMs: 0,
    })

    expect(token).toBeTruthy()
    expect(set).toHaveBeenCalledWith('lock:payment:notify:TL1', token, 'PX', 30_000, 'NX')
    await lock.release('lock:payment:notify:TL1', token as string)
    expect(evalScript).toHaveBeenCalledWith(expect.any(String), 1, 'lock:payment:notify:TL1', token)
  })

  it('连续抢占失败时返回 null', async () => {
    const { service } = fakeRedis([null, null, null])
    const lock = new RedisLockService(service)

    await expect(
      lock.acquireWithRetry('lock:payment:notify:TL1', {
        ttlMs: 30_000,
        attempts: 3,
        intervalMs: 0,
      }),
    ).resolves.toBeNull()
  })
})
```

`apps/server/test/form-body.middleware.test.ts`：

```ts
import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { formBodyMiddleware } from '../src/common/middleware/form-body.middleware.js'

function requestWith(body: string, contentType: string) {
  const req = Readable.from([Buffer.from(body)]) as unknown as Record<string, unknown> & {
    headers: Record<string, string>
    body?: Record<string, string>
    rawBody?: string
  }
  req.headers = { 'content-type': contentType }
  return req
}

describe('formBodyMiddleware', () => {
  it('解析 urlencoded 表单，保留 rawBody 供验签', async () => {
    const raw = 'out_trade_no=TL1&total_amount=10.00&subject=a%2Bb'
    const req = requestWith(raw, 'application/x-www-form-urlencoded;charset=utf-8')

    await new Promise<void>((resolve, reject) => {
      formBodyMiddleware(req as never, {} as never, (error) => (error ? reject(error) : resolve()))
    })

    expect(req.body).toEqual({ out_trade_no: 'TL1', total_amount: '10.00', subject: 'a+b' })
    expect(req.rawBody).toBe(raw)
  })

  it('非 urlencoded 请求直接放行', async () => {
    const req = requestWith('{}', 'application/json')
    const next = vi.fn()

    formBodyMiddleware(req as never, {} as never, next)

    expect(next).toHaveBeenCalled()
    expect(req.body).toBeUndefined()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

```bash
pnpm --filter @repo/server test test/redis-lock.service.test.ts
pnpm --filter @repo/server test test/form-body.middleware.test.ts
```

Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `RedisLockService` 与 `formBodyMiddleware`**

`redis-lock.service.ts`：

```ts
@Injectable()
export class RedisLockService {
  constructor(private readonly redisService: RedisService) {}

  /** SET NX PX 抢锁；返回 token 用于安全释放（释放时比对 token，避免误删他人锁）。 */
  private async acquire(key: string, ttlMs: number): Promise<string | null>

  /** 按固定间隔重试抢锁；全部失败返回 null，由调用方决定是否让支付宝稍后重试。 */
  async acquireWithRetry(
    key: string,
    options: { ttlMs: number; attempts: number; intervalMs: number },
  ): Promise<string | null>

  /** Lua 原子比对并删除，绝不在 token 不匹配时释放。 */
  async release(key: string, token: string): Promise<void>
}
```

实现要点：

- token 用 `randomUUID()`。
- `client.set(key, token, 'PX', ttlMs, 'NX')`，返回 `'OK'` 即成功。
- 重试用 `import { setTimeout as delay } from 'node:timers/promises'`，`await delay(options.intervalMs)`。
- 释放脚本：

```lua
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
end
return 0
```

- `redis.module.ts` 的 `providers` / `exports` 增加 `RedisLockService`。

`form-body.middleware.ts` 与 `json-body.middleware.ts` 同构：仅处理 `content-type` 以 `application/x-www-form-urlencoded` 开头的请求，1MB 上限，超限抛 `PayloadTooLargeException`，解析失败抛 `BadRequestException`。解析规则：

- `req.body`：`Object.fromEntries(new URLSearchParams(raw))`（解码值，供业务读取）。
- `(req as FormRequest).rawBody = raw`（原始值，供 `checkNotifySignV2` 验签）。

`app.module.ts` 的中间件链改为：

```ts
consumer
  .apply(RequestIdMiddleware, SecurityHeadersMiddleware, AccessLogMiddleware, FormBodyMiddleware)
  .forRoutes('{*path}')
```

- [ ] **Step 4: 运行测试确认通过**

```bash
pnpm --filter @repo/server test test/redis-lock.service.test.ts
pnpm --filter @repo/server test test/form-body.middleware.test.ts
```

Expected: PASS。

- [ ] **Step 5: 写回调编排服务的失败测试**

`apps/server/test/payment-notify.service.test.ts` 覆盖：

```ts
// 1) 验签失败：handle 返回 false，且未抢锁、未调用 confirmPaid
// 2) app_id 与配置不一致：返回 false，未调用 confirmPaid
// 3) 非 TRADE_SUCCESS/TRADE_FINISHED：返回 true（确认收到但不处理）
// 4) 抢锁失败：返回 false，未调用 confirmPaid
// 5) 正常成功：返回 true，confirmPaid 入参含 orderNo/tradeNo/totalAmountCents/rawNotifyPayload，最后释放锁
// 6) confirmPaid 抛 PAYMENT_STATUS_NOT_PAYABLE（延迟支付命中已关单）：返回 true，仍释放锁
```

替身约定：

- `ConfigService` 替身 `{ get: (key) => key === 'ALIPAY_APP_ID' ? 'app-1' : '' } as unknown as ConfigService`
- `AlipayService` 替身 `{ verifyNotifySign: vi.fn(() => true) }`
- `RedisLockService` 替身 `{ acquireWithRetry: vi.fn(async () => 'token'), release: vi.fn() }`
- `PaymentsService` 替身 `{ confirmPaid: vi.fn(async () => ({ credited: true })) }`
- 实例化顺序：`new PaymentNotifyService(config, alipay, lock, paymentsService)`

正常成功用例断言示例：

```ts
const ack = await service.handle(
  'out_trade_no=TL1&total_amount=10.00&trade_status=TRADE_SUCCESS&app_id=app-1',
  {
    out_trade_no: 'TL1',
    total_amount: '10.00',
    trade_status: 'TRADE_SUCCESS',
    app_id: 'app-1',
    trade_no: 't1',
  },
)

expect(ack).toBe(true)
expect(confirmPaid).toHaveBeenCalledWith({
  orderNo: 'TL1',
  tradeNo: 't1',
  totalAmountCents: 1000,
  rawNotifyPayload: expect.objectContaining({ out_trade_no: 'TL1' }),
})
expect(release).toHaveBeenCalled()
```

- [ ] **Step 6: 运行测试确认失败**

```bash
pnpm --filter @repo/server test test/payment-notify.service.test.ts
```

Expected: FAIL，`PaymentNotifyService` 不存在。

- [ ] **Step 7: 实现 `PaymentNotifyService` 与控制器**

`payment-notify.service.ts`：

```ts
@Injectable()
export class PaymentNotifyService {
  private readonly logger = new Logger(PaymentNotifyService.name)

  constructor(
    private readonly configService: ConfigService,
    private readonly alipayService: AlipayService,
    private readonly redisLock: RedisLockService,
    private readonly paymentsService: PaymentsService,
  ) {}

  /** 返回 true 时向支付宝回 success；false 时回 failure，让支付宝按自身策略重试。 */
  async handle(rawBody: string, decodedBody: Record<string, string>): Promise<boolean>
}
```

处理顺序固定：

1. `rawParams = parseRawForm(rawBody)`（按 `&`/`=` 拆分，**不做** URL decode）；`verifyNotifySign(rawParams)` 失败 → 告警并 `return false`。
2. `decodedBody.app_id !== configService.get('ALIPAY_APP_ID')` → 告警并 `return false`。
3. `trade_status` 不是 `TRADE_SUCCESS` / `TRADE_FINISHED` → `return true`（确认收到，不处理）。
4. `out_trade_no` 为空 → `return false`。
5. `lock:payment:notify:${out_trade_no}` 用 `acquireWithRetry(..., { ttlMs: 30_000, attempts: 10, intervalMs: 200 })` 抢锁；拿不到 → 告警并 `return false`。
6. `try` 内调用 `paymentsService.confirmPaid({ orderNo, tradeNo: decodedBody.trade_no ?? '', totalAmountCents: yuanToCents(decodedBody.total_amount ?? '0'), rawNotifyPayload: decodedBody })`，成功 `return true`。
7. `catch`：若 `BusinessException.code === ErrorCode.PaymentStatusNotPayable`（已关单后延迟支付）→ `logger.error` 记录人工审核告警并 `return true`（已收到资金，停止重试）；其他异常 `logger.error` 后 `return false`。
8. `finally`：`release(key, token)`。

`payment-notify.controller.ts`：

```ts
@Controller('payments/alipay')
export class PaymentNotifyController {
  constructor(private readonly notifyService: PaymentNotifyService) {}

  @Post('notify')
  async notify(@Req() req: PaymentFormRequest, @Res() res: NodeResponse): Promise<void> {
    // 回调必须返回纯文本，绕过全局信封；req.body / req.rawBody 由 FormBodyMiddleware 提供
  }
}
```

实现要点：`PaymentFormRequest extends NodeRequest { body?: Record<string, string>; rawBody?: string }`；用 `res.statusCode = 200`、`res.setHeader('Content-Type', 'text/plain; charset=utf-8')`、`res.end(ack ? 'success' : 'failure')` 直接写响应（`NodeResponse` 继承 `ServerResponse`）。**不要**返回对象，否则会被全局拦截器包成信封。

`payments.module.ts`：`controllers` 增加 `PaymentNotifyController`，`providers` 增加 `PaymentNotifyService`。

- [ ] **Step 8: 运行测试与类型检查**

```bash
pnpm --filter @repo/server test test/payment-notify.service.test.ts
pnpm --filter @repo/server typecheck
```

Expected: 全绿。

- [ ] **Step 9: 手工验证回调响应不是 JSON**

用测试环境启动服务后（无需真实签名，验签失败也应返回纯文本）：

```bash
curl -s -i -X POST http://localhost:3000/api/payments/alipay/notify \
  -H 'content-type: application/x-www-form-urlencoded' \
  -d 'out_trade_no=TL1&app_id=wrong'
```

Expected：HTTP 200，`Content-Type: text/plain`，body 为 `failure`，不是 `{ "code": ... }` 信封。

- [ ] **Step 10: 提交**

```bash
git add apps/server/src/common/middleware/form-body.middleware.ts apps/server/src/app.module.ts apps/server/src/modules/redis apps/server/src/modules/payments apps/server/test/redis-lock.service.test.ts apps/server/test/form-body.middleware.test.ts apps/server/test/payment-notify.service.test.ts
git commit -m "feat(server): 新增支付宝异步回调验签与分布式锁幂等入账"
```

---

### Task 5: 钱包模块与 Prompt Playground 扣减接口

**Files:**

- Create: `apps/server/src/modules/wallet/wallet.repository.ts`
- Create: `apps/server/src/modules/wallet/wallet.service.ts`
- Create: `apps/server/src/modules/wallet/wallet.controller.ts`
- Create: `apps/server/src/modules/wallet/wallet.module.ts`
- Create: `apps/server/src/modules/playground/playground.controller.ts`
- Create: `apps/server/src/modules/playground/playground.module.ts`
- Modify: `apps/server/src/app.module.ts`
- Create: `apps/server/test/wallet.service.test.ts`

**Interfaces:**

- Consumes: `wallets`、`walletTransactions`、`db.transaction`、`ErrorCode.InsufficientBalance`、`big.js`
- Produces:
  - `WalletEntity = typeof wallets.$inferSelect`
  - `WalletRepository.findByUserId(userId): Promise<WalletEntity | null>`
  - `WalletRepository.consume(userId, points): Promise<{ balance: number }>`
  - `WalletService.getWallet(userId): Promise<WalletDto>`
  - `WalletService.consume(userId, points): Promise<ConsumePointsResult>`
  - `GET /api/wallet`
  - `POST /api/playground/completions` → `PlaygroundResult`

- [ ] **Step 1: 写钱包服务的失败测试**

`apps/server/test/wallet.service.test.ts`：

```ts
import { ErrorCode } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import type { WalletRepository } from '../src/modules/wallet/wallet.repository.js'
import { WalletService } from '../src/modules/wallet/wallet.service.js'

function fakeRepo(overrides: { findByUserId?: unknown; consume?: unknown } = {}) {
  const findByUserId = vi.fn(overrides.findByUserId ?? (async () => null))
  const consume = vi.fn(overrides.consume ?? (async () => ({ balance: 90 })))
  return {
    repository: { findByUserId, consume } as unknown as WalletRepository,
    findByUserId,
    consume,
  }
}

describe('WalletService.getWallet', () => {
  it('没有钱包时返回 0 余额与 null 到期时间', async () => {
    const { repository } = fakeRepo()
    await expect(new WalletService(repository).getWallet('u1')).resolves.toEqual({
      balance: 0,
      subscriptionExpiresAt: null,
    })
  })

  it('有时间字段时输出 ISO 字符串', async () => {
    const { repository } = fakeRepo({
      findByUserId: async () => ({
        userId: 'u1',
        balance: 100,
        subscriptionExpiresAt: new Date('2027-01-13T00:00:00.000Z'),
        version: 2,
        updatedAt: new Date('2026-12-14T00:00:00.000Z'),
      }),
    })
    await expect(new WalletService(repository).getWallet('u1')).resolves.toEqual({
      balance: 100,
      subscriptionExpiresAt: '2027-01-13T00:00:00.000Z',
    })
  })
})

describe('WalletService.consume', () => {
  it('透传扣减结果并回显扣减点数', async () => {
    const { repository, consume } = fakeRepo({ consume: async () => ({ balance: 90 }) })
    await expect(new WalletService(repository).consume('u1', 10)).resolves.toEqual({
      balance: 90,
      chargedPoints: 10,
    })
    expect(consume).toHaveBeenCalledWith('u1', 10)
  })

  it('余额不足异常原样向上抛', async () => {
    const error = new BusinessException(
      ErrorCode.InsufficientBalance,
      'wallet.error.insufficient_balance',
      undefined,
      409,
    )
    const { repository } = fakeRepo({
      consume: async () => {
        throw error
      },
    })

    await expect(new WalletService(repository).consume('u1', 10)).rejects.toBe(error)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

```bash
pnpm --filter @repo/server test test/wallet.service.test.ts
```

Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现钱包仓储（原子扣减）**

`wallet.repository.ts` 的 `consume` 必须在一个 `db.transaction` 内：

```ts
@Injectable()
export class WalletRepository {
  async findByUserId(userId: string): Promise<WalletEntity | null>

  /** 单条原子 UPDATE 扣减：余额不足时影响 0 行，绝不允许负数。 */
  async consume(userId: string, points: number): Promise<{ balance: number }>
}
```

`consume` 要点：

```ts
return db.transaction(async (tx) => {
  await tx.insert(wallets).values({ userId }).onConflictDoNothing()

  // 条件更新本身就承担了并发控制：只有 balance >= points 才会命中
  const [updated] = await tx
    .update(wallets)
    .set({ balance: sql`${wallets.balance} - ${points}`, version: sql`${wallets.version} + 1` })
    .where(and(eq(wallets.userId, userId), gte(wallets.balance, points)))
    .returning()

  if (!updated) {
    throw new BusinessException(
      ErrorCode.InsufficientBalance,
      MessageKey.InsufficientBalance,
      { required: points },
      HttpStatus.CONFLICT,
    )
  }

  const balanceAfter = updated.balance
  const balanceBefore = new Big(balanceAfter).plus(points).toNumber()
  const refNo = uuidv7()
  await tx.insert(walletTransactions).values({
    id: refNo,
    userId,
    type: 'CONSUME',
    amount: -points,
    balanceBefore,
    balanceAfter,
    refNo,
  })

  return { balance: balanceAfter }
})
```

- [ ] **Step 4: 实现钱包服务、控制器与模块**

`wallet.service.ts`：

```ts
@Injectable()
export class WalletService {
  constructor(private readonly repository: WalletRepository) {}

  async getWallet(userId: string): Promise<WalletDto> {
    const row = await this.repository.findByUserId(userId)
    return {
      balance: row?.balance ?? 0,
      subscriptionExpiresAt: row?.subscriptionExpiresAt?.toISOString() ?? null,
    }
  }

  async consume(userId: string, points: number): Promise<ConsumePointsResult> {
    const { balance } = await this.repository.consume(userId, points)
    return { balance, chargedPoints: points }
  }
}
```

`wallet.controller.ts`：`@Controller('wallet')` + `@UseGuards(SessionGuard)`；`@Get()` 返回 `getWallet(user.id)`。

`wallet.module.ts`：`providers: [WalletRepository, WalletService, SessionGuard]`，`controllers: [WalletController]`，`exports: [WalletService]`。

- [ ] **Step 5: 实现 Playground 接口与模块**

`playground.controller.ts`：

```ts
@Controller('playground')
@UseGuards(SessionGuard)
export class PlaygroundController {
  constructor(private readonly walletService: WalletService) {}

  @Post('completions')
  async complete(
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(playgroundRequestSchema)) input: PlaygroundRequest,
  ): Promise<PlaygroundResult> {
    const { balance, chargedPoints } = await this.walletService.consume(user.id, input.points)
    // 模拟 AI 调用：返回 i18n Key，由前端渲染，不在后端硬编码文案
    return { replyKey: 'playground.mock_reply', balance, chargedPoints }
  }
}
```

`playground.module.ts`：`imports: [WalletModule]`，`providers: [SessionGuard]`，`controllers: [PlaygroundController]`。

`app.module.ts` 的 `imports` 增加 `WalletModule`、`PlaygroundModule`。

- [ ] **Step 6: 运行测试、类型检查与接口验证**

```bash
pnpm --filter @repo/server test
pnpm --filter @repo/server typecheck
```

Expected: 全绿。启动后未登录访问 `GET /api/wallet` 返回 401 信封；登录后返回 `code: "SUCCESS"` 且 `data.balance` 为数字。

- [ ] **Step 7: 提交**

```bash
git add apps/server/src/modules/wallet apps/server/src/modules/playground apps/server/src/app.module.ts apps/server/test/wallet.service.test.ts
git commit -m "feat(server): 新增钱包余额与 Prompt Playground 原子扣减接口"
```

---

### Task 6: BullMQ 主动查单与超时关单任务

**Files:**

- Modify: `apps/server/package.json`（新增 `bullmq@6.7.14`）
- Create: `apps/server/src/modules/queue/queue.constants.ts`
- Create: `apps/server/src/modules/queue/order-queue.service.ts`
- Create: `apps/server/src/modules/queue/queue.module.ts`
- Create: `apps/server/src/modules/queue/order-jobs.handler.ts`
- Create: `apps/server/src/modules/queue/order-jobs.processor.ts`
- Create: `apps/server/src/modules/queue/jobs.module.ts`
- Modify: `apps/server/src/modules/orders/orders.service.ts`
- Modify: `apps/server/src/modules/orders/orders.module.ts`
- Modify: `apps/server/src/app.module.ts`
- Modify: `apps/server/test/orders.service.test.ts`
- Create: `apps/server/test/order-jobs.handler.test.ts`

**Interfaces:**

- Consumes: `PaymentsService.syncOrderWithChannel`、`PaymentsService.closeExpiredOrder`、`ConfigService.get('REDIS_URL')`
- Produces:
  - `ORDER_QUEUE_NAME = 'order-lifecycle'`
  - `ORDER_JOB = { Query: 'query-order', Close: 'close-order' }`
  - `OrderQueueService.enqueueOrderJobs(orderNo): Promise<void>`
  - `OrderJobsHandler.handle(job: { name: string; data: { orderNo: string } }): Promise<void>`
  - 订单创建成功后自动投递 +1m / +3m / +10m 查单与 +15m 关单任务

- [ ] **Step 1: 安装 BullMQ**

```bash
pnpm --filter @repo/server add bullmq@6.7.14
```

- [ ] **Step 2: 写任务处理器的失败测试**

`apps/server/test/order-jobs.handler.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest'
import type { PaymentsService } from '../src/modules/payments/payments.service.js'
import { ORDER_JOB } from '../src/modules/queue/queue.constants.js'
import { OrderJobsHandler } from '../src/modules/queue/order-jobs.handler.js'

function fakePayments() {
  const syncOrderWithChannel = vi.fn(async () => 'ignored' as const)
  const closeExpiredOrder = vi.fn(async () => undefined)
  return {
    payments: { syncOrderWithChannel, closeExpiredOrder } as unknown as PaymentsService,
    syncOrderWithChannel,
    closeExpiredOrder,
  }
}

describe('OrderJobsHandler', () => {
  it('query-order 调主动查单', async () => {
    const { payments, syncOrderWithChannel } = fakePayments()
    await new OrderJobsHandler(payments).handle({ name: ORDER_JOB.Query, data: { orderNo: 'TL1' } })
    expect(syncOrderWithChannel).toHaveBeenCalledWith('TL1')
  })

  it('close-order 调超时关单', async () => {
    const { payments, closeExpiredOrder } = fakePayments()
    await new OrderJobsHandler(payments).handle({ name: ORDER_JOB.Close, data: { orderNo: 'TL1' } })
    expect(closeExpiredOrder).toHaveBeenCalledWith('TL1')
  })

  it('未知任务名抛错，交由 BullMQ 标记失败', async () => {
    const { payments } = fakePayments()
    await expect(
      new OrderJobsHandler(payments).handle({ name: 'unknown', data: { orderNo: 'TL1' } }),
    ).rejects.toThrow('unknown')
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

```bash
pnpm --filter @repo/server test test/order-jobs.handler.test.ts
```

Expected: FAIL，模块不存在。

- [ ] **Step 4: 实现任务常量、生产者、处理器与模块**

`queue.constants.ts`：

```ts
export const ORDER_QUEUE_NAME = 'order-lifecycle'
export const ORDER_JOB = { Query: 'query-order', Close: 'close-order' } as const
/** 下单后 +1m / +3m / +10m 主动查单，覆盖 Webhook 漏接 */
export const QUERY_DELAYS_MS = [60_000, 180_000, 600_000] as const
/** +15m 超时关单，与 orders.expired_at 默认值一致 */
export const CLOSE_DELAY_MS = 900_000
```

`order-queue.service.ts`：

```ts
@Injectable()
export class OrderQueueService implements OnModuleDestroy {
  private readonly queue: Queue
  private readonly connection: Redis

  constructor(configService: ConfigService) {
    // BullMQ 要求 maxRetriesPerRequest: null；单独建连，不复用 RedisService 的 commandTimeout 连接
    this.connection = new Redis(configService.get('REDIS_URL'), { maxRetriesPerRequest: null })
    this.queue = new Queue(ORDER_QUEUE_NAME, { connection: this.connection })
  }

  async enqueueOrderJobs(orderNo: string): Promise<void>

  async onModuleDestroy(): Promise<void> {
    await this.queue.close()
    await this.connection.quit()
  }
}
```

`enqueueOrderJobs` 用 `Promise.all` 投递 4 个任务：3 个 `ORDER_JOB.Query`（`delay` 取 `QUERY_DELAYS_MS`，`jobId: \`query:${orderNo}:${delay}\``，`attempts: 3`，`backoff: { type: 'exponential', delay: 5_000 }`）与 1 个 `ORDER_JOB.Close`（`delay: CLOSE_DELAY_MS`，`jobId: \`close:${orderNo}\``，`attempts: 1`）。均设置 `removeOnComplete: 1000`、`removeOnFail: 1000` 防止队列无限堆积。

`order-jobs.handler.ts`：

```ts
@Injectable()
export class OrderJobsHandler {
  constructor(private readonly paymentsService: PaymentsService) {}

  async handle(job: { name: string; data: { orderNo: string } }): Promise<void>
}
```

按 `job.name` 分派到 `syncOrderWithChannel` / `closeExpiredOrder`，未知任务名抛错。

`order-jobs.processor.ts`：实现 `OnModuleInit` / `OnModuleDestroy`，在 `onModuleInit` 用独立 `new Redis(REDIS_URL, { maxRetriesPerRequest: null })` 创建 `new Worker(ORDER_QUEUE_NAME, (job) => this.handler.handle({ name: job.name, data: job.data }), { connection })`；`onModuleDestroy` 依次 `worker.close()`、`connection.quit()`。

`queue.module.ts`：`providers/exports: [OrderQueueService]`。

`jobs.module.ts`：`imports: [PaymentsModule]`，`providers: [OrderJobsHandler, OrderJobsProcessor]`。

`app.module.ts` 的 `imports` 增加 `JobsModule`（`QueueModule` 由 `OrdersModule` 导入）。

- [ ] **Step 5: 下单成功后投递延时任务**

`orders.service.ts` 构造函数增加第 4 个依赖 `private readonly orderQueue: OrderQueueService`（顺序：repository → products → orderNo → orderQueue）。`create` 在 `repository.insert` 成功后：

```ts
try {
  await this.orderQueue.enqueueOrderJobs(orderNo)
} catch (cause) {
  // 订单已落库，投递失败不能回滚下单；Webhook 与人工查单仍可兜底
  this.logger.error(
    `订单 ${orderNo} 延时任务投递失败: ${cause instanceof Error ? cause.message : String(cause)}`,
  )
}
```

`orders.module.ts` 的 `imports` 增加 `QueueModule`。

更新 `apps/server/test/orders.service.test.ts`：所有 `new OrdersService(...)` 补第 4 个参数 `{ enqueueOrderJobs: vi.fn(async () => undefined) } as unknown as OrderQueueService`；新增两条用例：

```ts
// 1) 正常下单后调用 enqueueOrderJobs(orderNo)
// 2) enqueueOrderJobs 抛错时下单仍成功返回（不因队列故障回滚订单）
```

- [ ] **Step 6: 运行测试、类型检查与启动验证**

```bash
pnpm --filter @repo/server test
pnpm --filter @repo/server typecheck
pnpm --filter @repo/server build
```

Expected: 测试全绿；构建成功。启动后 Redis 中出现 `bull:order-lifecycle:*` 键（下一单即可验证），服务退出时无连接泄漏告警。

- [ ] **Step 7: 提交**

```bash
git add apps/server/package.json pnpm-lock.yaml apps/server/src/modules/queue apps/server/src/modules/orders apps/server/src/app.module.ts apps/server/test/orders.service.test.ts apps/server/test/order-jobs.handler.test.ts
git commit -m "feat(server): 接入 BullMQ 主动查单与超时关单任务"
```

---

### Task 7: 真实数据库并发与幂等集成测试

**Files:**

- Create: `apps/server/vitest.integration.config.ts`
- Modify: `apps/server/vitest.config.ts`（排除 integration 目录）
- Modify: `apps/server/package.json`（新增 `"test:integration": "vitest run --config vitest.integration.config.ts"`）
- Create: `apps/server/test/integration/fixtures.ts`
- Create: `apps/server/test/integration/payment-flow.integration.test.ts`
- Create: `apps/server/test/integration/wallet-concurrency.integration.test.ts`

**Interfaces:**

- Consumes: 真实 `@repo/db`、真实 `ioredis`、`PaymentsService`、`PaymentsRepository`、`PaymentNotifyService`、`RedisLockService`、`WalletService`、`WalletRepository`
- Produces: 可重复运行的集成测试命令 `pnpm --filter @repo/server test:integration`

- [ ] **Step 1: 配置集成测试运行环境**

`apps/server/vitest.integration.config.ts`：

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    setupFiles: ['./test/setup.ts'],
    include: ['test/integration/**/*.integration.test.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
```

`apps/server/vitest.config.ts` 增加 `exclude: ['test/integration/**', '**/node_modules/**', '**/dist/**']`（覆盖默认 exclude 时必须把默认项写回），保证默认 `pnpm test` 不依赖数据库。

`apps/server/package.json` 增加 `"test:integration": "vitest run --config vitest.integration.config.ts"`。

- [ ] **Step 2: 编写隔离夹具**

`test/integration/fixtures.ts` 提供：

- `createUser(prefix: string): Promise<string>`：向 `users` 插入一条 `{ id: \`${prefix}-${randomUUID()}\`, name, email: \`${id}@test.local\` }`。
- `createProduct(overrides)`：插入固定 UUID（`randomUUID` 生成但符合 uuid 格式）的点卡 / 订阅商品，返回 `ProductEntity`。
- `createOrder({ userId, productId, orderNo, status? })`：插入订单，默认 `PENDING`，`expiredAt` 为未来 15 分钟。
- `createInitPayment(orderNo, amountCents)`：插入 `INIT` 支付流水。
- `cleanup({ userId, productId, orderNos })`：按外键顺序删除 `walletTransactions` → `paymentRecords` → `orders` → `wallets` → `products` → `users`。
- `readWalletBalance(userId)`：`SELECT balance FROM wallets`，不存在返回 0。
- `countLedger(userId, type)`：`SELECT count(*)`。
- `readOrderStatus(orderNo)`：`SELECT status FROM orders`。

所有夹具用 `try/finally` 或 `afterEach` 清理，禁止依赖执行顺序。

- [ ] **Step 3: 写支付回调幂等集成测试**

`payment-flow.integration.test.ts` 使用真实 `PaymentsRepository`、真实 `RedisLockService`、真实 `PaymentNotifyService`；`AlipayService` 用 `{ verifyNotifySign: () => true, queryTrade, closeTrade }` 替身（验签本身已在 Task 2 单测覆盖），`PaymentGateway` 用 `{ emitPaymentSuccess: vi.fn() }` 替身，`OrdersService` 用空替身占位（confirm / sync / close 不走下单链路）。`decodedBody.app_id` 取 `new ConfigService().get('ALIPAY_APP_ID')`，保证与回调校验一致。

用例与断言：

```ts
it('同一订单并发 10 次回调只入账一次', async () => {
  // 点卡 1000 分 / 1000 积分，订单 PENDING
  const results = await Promise.all(
    Array.from({ length: 10 }, () => notify.handle(rawBody, decodedBody)),
  )

  expect(results.every(Boolean)).toBe(true)
  expect(await readWalletBalance(userId)).toBe(1000)
  expect(await countLedger(userId, 'RECHARGE')).toBe(1)
  // 订单 PAID、支付流水 SUCCESS 且 tradeNo 已写入
})

it('回调金额与订单金额不一致时账本零变化', async () => {
  // total_amount=9.99 而订单 10.00
  await expect(notify.handle(rawBody, decodedBody)).resolves.toBe(false)
  expect(await readWalletBalance(userId)).toBe(0)
  expect(await countLedger(userId, 'RECHARGE')).toBe(0)
  // 订单仍为 PENDING（事务回滚）
})

it('主动查单补偿与 notify 共用幂等逻辑，只入账一次', async () => {
  // alipay.queryTrade 返回 TRADE_SUCCESS，PaymentsService 连续 sync 两次
  await payments.syncOrderWithChannel(orderNo)
  const second = await payments.syncOrderWithChannel(orderNo)
  expect(second).toBe('ignored')
  expect(await readWalletBalance(userId)).toBe(1000)
  expect(await countLedger(userId, 'RECHARGE')).toBe(1)
})

it('已关单后收到支付成功回调保持 CLOSED 且不发积分', async () => {
  await repository.closePendingOrder(orderNo)
  const ack = await notify.handle(rawBody, decodedBody)
  expect(ack).toBe(true) // 已收到资金，停止重试，等待人工处理
  expect(await readOrderStatus(orderNo)).toBe('CLOSED')
  expect(await readWalletBalance(userId)).toBe(0)
  expect(await countLedger(userId, 'RECHARGE')).toBe(0)
})
```

- [ ] **Step 4: 写钱包并发扣减集成测试**

`wallet-concurrency.integration.test.ts`：

```ts
it('余额 100、并发 10 次各扣 30，只成功 3 次且终态余额 10', async () => {
  // 先插入一条 amount=100 的 RECHARGE 流水并把 wallets.balance 置为 100，
  // 保证 balance == SUM(wallet_transactions.amount) 不变量成立
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, () => walletService.consume(userId, 30)),
  )

  const fulfilled = results.filter((item) => item.status === 'fulfilled')
  const rejected = results.filter((item) => item.status === 'rejected')
  expect(fulfilled).toHaveLength(3)
  expect(rejected).toHaveLength(7)
  for (const item of rejected) {
    expect((item as PromiseRejectedResult).reason).toBeInstanceOf(BusinessException)
    expect(((item as PromiseRejectedResult).reason as BusinessException).code).toBe(
      ErrorCode.InsufficientBalance,
    )
  }
  expect(await readWalletBalance(userId)).toBe(10)
  expect(await countLedger(userId, 'CONSUME')).toBe(3)
})
```

另加一条不变量断言用例：任取一个成功用户，`wallets.balance === SUM(wallet_transactions.amount)`。

- [ ] **Step 5: 运行集成测试（需本地 Postgres + Redis）**

```bash
docker compose -f docker-compose.dev.yml up -d
pnpm --filter @repo/db db:migrate
pnpm --filter @repo/server test:integration
```

Expected: 全部用例 PASS。记录并发数与终态余额 / 流水条数作为提交证据。

- [ ] **Step 6: 回归单元测试**

```bash
pnpm --filter @repo/server test
```

Expected: 单元测试仍全绿（集成测试已被 `exclude` 排除）。

- [ ] **Step 7: 提交**

```bash
git add apps/server/vitest.integration.config.ts apps/server/vitest.config.ts apps/server/package.json apps/server/test/integration
git commit -m "test(server): 新增账本并发与回调幂等集成测试"
```

---

### Task 8: 前端钱包页与 Prompt Playground 测试台

**Files:**

- Create: `apps/web/src/features/wallet/api.ts`
- Create: `apps/web/src/routes/wallet.tsx`
- Modify: `apps/web/src/components/site-header.tsx`（登录后增加钱包入口）
- Modify: `apps/web/src/i18n/locales/zh-CN.ts`
- Modify: `apps/web/src/i18n/locales/en-US.ts`
- Create: `apps/web/test/wallet-api.test.ts`

**Interfaces:**

- Consumes: `apiGet` / `apiPost`、`WalletDto`、`PlaygroundRequest`、`PlaygroundResult`、`authClient`、`useQuery` / `useQueryClient`
- Produces:
  - `walletQueryKey = ['wallet']`
  - `useWallet(enabled: boolean): UseQueryResult<WalletDto>`
  - `newIdempotencyKey(): string`（`crypto.randomUUID()`）
  - `runPlayground(input: PlaygroundRequest): Promise<PlaygroundResult>`
  - `/wallet` 页面（余额、播放测试台、并发压测）

> **幂等键约束（后端 Task 5 已强制）**：`POST /api/playground/completions` 的 `idempotencyKey` 是必填字段，服务端按它去重扣费。
> - 一次“用户提交意图”对应一个键，**请求重试必须复用同一个键**，否则重试会二次扣费；
> - 用户**主动再点一次运行**（明确要跑第二次）必须生成新键，否则会被服务端当成重复请求吞掉、不扣费也不返回新结果；
> - 并发压测的每个请求都必须用**各自独立**的键，否则 N 个请求会塌缩成一次扣减，压测结果失真。

- [ ] **Step 1: 写钱包请求封装的失败测试**

`apps/web/test/wallet-api.test.ts`：

```ts
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/lib/api-error'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('runPlayground', () => {
  it('POST playground/completions 并解包 data', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            code: 'SUCCESS',
            messageKey: 'common.ok',
            message: 'ok',
            data: { replyKey: 'playground.mock_reply', balance: 90, chargedPoints: 10 },
            timestamp: 1,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const { runPlayground } = await import('../src/features/wallet/api')
    await expect(
      runPlayground({ prompt: 'hi', points: 10, idempotencyKey: 'idem-key-0001' }),
    ).resolves.toEqual({
      replyKey: 'playground.mock_reply',
      balance: 90,
      chargedPoints: 10,
    })
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('playground/completions'),
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('余额不足时抛 ApiError 并携带 INSUFFICIENT_BALANCE', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              code: 'INSUFFICIENT_BALANCE',
              messageKey: 'wallet.error.insufficient_balance',
              message: '算力积分余额不足',
              data: null,
              timestamp: 1,
            }),
            { status: 409, headers: { 'content-type': 'application/json' } },
          ),
      ),
    )

    const { runPlayground } = await import('../src/features/wallet/api')
    const error = await runPlayground({
      prompt: 'hi',
      points: 10,
      idempotencyKey: 'idem-key-0002',
    }).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).code).toBe('INSUFFICIENT_BALANCE')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

```bash
pnpm --filter @repo/web test test/wallet-api.test.ts
```

Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现钱包请求层**

`features/wallet/api.ts`：

```ts
import type { PlaygroundRequest, PlaygroundResult, WalletDto } from '@repo/shared'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { apiGet, apiPost } from '@/lib/api-client'

export const walletQueryKey = ['wallet'] as const

export function useWallet(enabled: boolean): UseQueryResult<WalletDto> {
  return useQuery({
    queryKey: walletQueryKey,
    queryFn: () => apiGet<WalletDto>('wallet'),
    enabled,
  })
}

/** 生成一次“用户提交意图”的幂等键；重试复用、重新运行重取。 */
export function newIdempotencyKey(): string {
  return crypto.randomUUID()
}

export function runPlayground(input: PlaygroundRequest): Promise<PlaygroundResult> {
  return apiPost<PlaygroundResult>('playground/completions', input)
}
```

- [ ] **Step 4: 运行测试确认通过**

```bash
pnpm --filter @repo/web test test/wallet-api.test.ts
```

Expected: PASS。

- [ ] **Step 5: 实现钱包页**

`routes/wallet.tsx` 要点：

- `const { data: session } = authClient.useSession()`；未登录时只显示登录入口（`Link to="/login" search={{ next: '/wallet' }}`），不发起请求。
- `const walletQuery = useWallet(Boolean(session))`；加载态显示 `common.loading`，错误 toast。
- 余额卡片：`{wallet.data?.balance ?? 0}`，订阅到期时间非空时显示 `wallet.subscription_expires`。
- Prompt Playground 表单：`textarea`（prompt）+ `number` 输入（points，默认 10），提交调 `runPlayground`，成功后 `toast.success(t('wallet.playground.reply', { points: result.chargedPoints }))`、展示 `t(result.replyKey, { points: result.chargedPoints })`，并 `await walletQuery.refetch()`。
  - 提交前用 `useRef` 持有当前意图的幂等键：点击时若为空则 `newIdempotencyKey()` 生成并保存，**自动重试 / 用户重试同一请求时复用该键**；请求成功或失败后清空，下一次点击重新生成。
  - `disabled={pending}` 仍需保留，但它只是体验优化，正确性由幂等键保证（多标签页、弱网重放都覆盖得住）。
- 并发压测：count 输入（默认 10）、points 输入，点击后用 `Promise.allSettled(Array.from({ length: count }, () => runPlayground({ prompt: 'concurrency', points, idempotencyKey: newIdempotencyKey() })))` 并发请求，**每个请求各自生成独立幂等键**（共用同一个键会被服务端去重，压测会退化成一次扣减），统计成功 / 失败数并 `toast.info(t('wallet.concurrency.result', { success, failed }))`，随后 `refetch()`；失败原因中 `INSUFFICIENT_BALANCE` 属预期，不逐条弹错。
- 失败兜底：`cause instanceof Error ? cause.message : t('common.internal_error')`。

- [ ] **Step 6: 导航与 i18n**

`site-header.tsx`：登录态下在用户名旁增加 `<Link to="/wallet" className="text-sm text-muted-foreground hover:underline">{t('nav.wallet')}</Link>`。

`zh-CN.ts` 增加：

```ts
nav: { wallet: '钱包' },
wallet: {
  title: '我的钱包',
  balance: '算力积分余额',
  subscription_expires: '会员到期时间',
  need_login: '请先登录后查看钱包',
  playground: {
    title: 'Prompt Playground 测试台',
    prompt: '提示词',
    points: '消耗算力点',
    run: '运行',
    reply: '本次消耗 {{points}} 点',
  },
  concurrency: {
    title: '并发扣减压测',
    count: '并发请求数',
    run: '开始并发测试',
    result: '成功 {{success}} 次，余额不足 {{failed}} 次',
  },
},
playground: { mock_reply: '模拟回复：已处理你的请求，本次消耗 {{points}} 点算力。' },
```

`en-US.ts` 增加对应英文文案（`nav.wallet: 'Wallet'`、`wallet.title: 'My Wallet'`、`playground.mock_reply: 'Mock reply: request processed, {{points}} credits consumed.'` 等）。

> 注意：`playground.mock_reply` 必须放在顶层 `playground` 命名空间，后端返回的 `replyKey` 原样是 `playground.mock_reply`。

- [ ] **Step 7: 类型检查与页面验证**

```bash
pnpm --filter @repo/web typecheck
pnpm --filter @repo/web dev
```

Expected：登录后访问 `http://localhost:5173/wallet` 看到余额与测试台；运行一次 Playground 后余额减少；并发测试在余额不足时统计出失败次数且余额不为负。**同一意图连点两次只扣一次**（复用幂等键），余额不变；点“重新运行”则生成新键正常扣费。`routeTree.gen.ts` 由 TanStack Router Vite 插件自动生成，**禁止手改**。

- [ ] **Step 8: 提交**

```bash
git add apps/web/src/features/wallet apps/web/src/routes/wallet.tsx apps/web/src/routeTree.gen.ts apps/web/src/components/site-header.tsx apps/web/src/i18n/locales apps/web/test/wallet-api.test.ts
git commit -m "feat(web): 新增钱包余额与 Prompt Playground 并发测试台"
```

---

### Task 9: 全量回归与沙箱端到端验收

**Files:**

- 无代码改动（仅验证；若发现问题回到对应任务修复）

**Interfaces:**

- Consumes: Phase 3 全部实现
- Produces: 可复现的验收记录

- [ ] **Step 1: 全量回归**

```bash
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

Expected：四个包单元测试全绿；typecheck 0 错误；Biome 无告警；web / server 构建成功。

- [ ] **Step 2: 集成测试回归**

```bash
pnpm --filter @repo/server test:integration
```

Expected：并发回调、并发扣减、金额不一致、延迟支付、查单补偿全部 PASS，记录终态余额与流水条数。

- [ ] **Step 3: 沙箱端到端验收（需真实支付宝沙箱密钥与内网穿透）**

1. `pnpm --filter @repo/db db:seed`，启动 server + web，并用 cloudflared / ngrok 把 `3000` 暴露为公网地址。
2. 把 `.env` 的 `ALIPAY_NOTIFY_URL` 改为 `https://<tunnel>/api/payments/alipay/notify`，重启 server。
3. 注册新用户 → 购买 10 元点卡 → 在支付宝沙箱完成支付。
4. 断言：浏览器收银台弹窗收到 Socket.IO `payment.success` 后自动关闭；`/wallet` 余额增加 1000；数据库 `orders.status = PAID`、`payment_records.status = SUCCESS` 且有 `trade_no` 与 `raw_notify_payload`、`wallet_transactions` 只有 1 条 `RECHARGE`、其 `amount = 1000`。
5. 支付宝重复回调（沙箱可重发通知）：余额不再增加，流水仍为 1 条。
6. 新建订单后不支付：15 分钟后订单自动变 `CLOSED`，支付流水变 `CLOSED`，支付宝交易被关闭。
7. 手动断开内网穿透后立即支付：+1m / +3m / +10m 主动查单会把订单补偿为 `PAID` 并入账一次。
8. 购买 30 天订阅：积分不变，`wallets.subscription_expires_at` 增加 30 天；重复回调不重复延长。
9. 在 `/wallet` 用并发测试台对同一账户并发扣减，观察成功数不超过余额允许的次数，余额从不为负。

- [ ] **Step 4: 提交验收记录**

若 Step 1-3 有修复，按性质拆分提交；全部通过后无需额外提交（验收记录留在会话中）。

---

## 自检结果

- **Spec 覆盖**：§3.2 订单状态机（Task 3/7）、§3.3 支付流水（Task 3/4）、§3.5 钱包（Task 3/5）、§3.6 不可篡改账本与唯一约束（Task 3/7）、§4.2 回调验签/锁/事务/提交后返回 success（Task 3/4）、§4.3 状态机（Task 3/7）、§4.4 BullMQ 查单与关单（Task 6）、§4.5 原子扣减（Task 5/7）、§5 Phase 3 三项交付（Task 2-7）均已落到任务。
- **Review Focus 均有测试**：并发回调（Task 7）、金额不一致（Task 3/7）、延迟支付（Task 3/7）、并发扣减（Task 5/7）、查单补偿幂等（Task 6/7）。
- **类型一致性**：`PaidOrderInput`、`ConfirmPaidOutcome`、`WalletDto`、`ConsumePointsResult`、`PlaygroundResult` 在 shared / repository / service / controller / web 五处命名一致。
- **比例**：计划只给出签名、关键值与算法骨架（事务顺序、Lua 脚本、原子 UPDATE），未替实现者写完整业务代码。
