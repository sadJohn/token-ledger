# TokenLedger Phase 4 退款闭环与自动化对账中心实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: 使用 executing-plans 逐任务实现本计划。步骤用 `- [ ]` 跟踪。

**Goal:** 打通「管理员发起退款 → 校验可退额度与积分 → 渠道原路退款 → 扣回积分/回退会员天数 → 订单进入退款终态」的资金反向闭环，并交付每日自动对账（本地模拟账单 + 三类差异识别 + 管理后台报表）。

**Architecture:** 契约先行：`@repo/shared` 新增退款 / 对账 DTO、错误码与纯函数（可退金额、扣回积分、回退天数，全部 `big.js`）；`packages/db` 给 `users` 加 `role`、给 `refund_records` 加幂等键，新增 `reconciliation_runs` / `reconciliation_discrepancies` 两张表；`apps/server` 新增 `AdminGuard`（读会话用户的 `role`）、`RefundsModule`（行锁顺序固定为「订单 → 钱包」，先扣积分落退款单再调渠道，渠道异常用退款查询判定后补偿）、`ReconciliationModule`（账单来源抽象 + 模拟账单生成器 + 差异比对 + 每日 BullMQ 重复任务）；`apps/web` 新增 `/admin/refunds` 与 `/admin/reconciliation` 两个仅管理员可见的页面。

**Tech Stack:** NestJS 12.6.3（NodeAdapter）、Drizzle ORM 1.0.0-rc.6、alipay-sdk 4.14.0、bullmq 6.7.14、ioredis 6.1.1、zod 4.6.7、big.js 7.0.1、dayjs 1.11.23、uuidv7 1.2.1、papaparse（新增）、React 19.3.1 + TanStack Router/Query/Table（新增）+ Recharts（新增）+ ky 2.3.0。

**Spec:** `PROJECT_SPEC.md`（§3.2 orders、§3.3 payment_records、§3.4 refund_records、§3.6 wallet_transactions、§4 不变量、§5 Phase 4）。

## Global Constraints

- 只用 pnpm；新增依赖写精确版本（`pnpm add --save-exact`），禁止 `^`/`latest`：本次只新增 `papaparse`（server）、`@tanstack/react-table` 与 `recharts`（web），不预装其他包。
- 所有金额是「分」整数（`BIGINT`）；元/分换算只能用 `yuanToCents` / `centsToYuan`，禁止原生浮点；比例运算（可退金额、扣回积分、回退天数）一律 `big.js`，**统一向下取整**，并在 shared 里实现，禁止在 Service 里散算。
- 钱包积分是整数；扣减/加回必须在事务内对 `wallets` 行 `SELECT ... FOR UPDATE` 后写入，禁止裸 `balance = balance - x` 之后再补账本。
- 加锁顺序固定：**先订单行锁，后钱包行锁**（与支付入账一致，避免 AB-BA 死锁）。
- 时间一律 UTC 存库；对外 DTO 时间字段为 ISO 字符串；日粒度计算用 `dayjs`，一天按 86 400 000 ms。
- 所有 HTTP 响应必须经全局信封（`code`/`messageKey`/`message`/`data`/`timestamp`）；唯一例外仍是 `/api/payments/alipay/notify` 纯文本。
- 业务错误必须 `throw new BusinessException(ErrorCode.X, MessageKey.X, params?, HttpStatus.Y)`；Service 禁止硬编码文案；新增 Key 必须同时改 `apps/server/src/common/i18n/messages.ts` 的 zh-CN 与 en-US。
- 数据库唯一约束是幂等兜底：退款流水 `wallet_transactions(user_id, type, ref_no)` 已有唯一索引；本次新增 `refund_records.idempotency_key` 唯一索引。
- shared / db / server 为 ESM，相对导入带 `.js`；`apps/web` 不带后缀。TypeScript `strict: true`、禁止 `any`；只用 Biome。
- 服务端单元测试用 vitest 直接 `new` 类 + 替身，不使用 `@nestjs/testing`；需要真实行锁 / 唯一约束 / Redis 的用例放 `apps/server/test/integration`，跑 `pnpm --filter @repo/server test:integration`。
- 每个任务单独提交，Conventional Commits，scope 取包名（`shared` / `db` / `server` / `web`）。

## Review Focus

1. 同一订单并发提交两笔退款（不同 idempotencyKey）时，累计退款额绝不能超过订单金额：第二笔必须被拒绝且账本零变化 → Task 3 仓储并发用例 + Task 5 集成用例。
2. 同一 idempotencyKey 重复提交（前端连点 / 网络重试）只能扣一次积分、打一次渠道退款：第二次必须原样返回首次结果 → Task 3 仓储幂等用例 + Task 5 集成用例。
3. 用户余额已被消耗到不足以扣回时，退款必须拒绝（不允许把余额扣成负数），且不产生渠道退款 → Task 2 纯函数边界用例 + Task 3 仓储用例。
4. 渠道退款接口超时/异常（沙箱实测出现过 504）时，不能既扣了积分又没有退款：必须用退款查询确认渠道结果，确认未退款才补偿回滚 → Task 4 服务用例（渠道抛错 + 查询返回失败）。
5. 订阅退款的未使用天数按「ceil 剩余天数 / durationDays × amountCents」向上对齐可退金额，全额退完后到期时间不得晚于当前时间；账单里出现本地没有的 `out_trade_no`（本地漏单）必须单独归类而不是被忽略 → Task 2 纯函数用例 + Task 7 差异比对用例。

---

### Task 1: 共享契约（退款 / 对账 DTO、纯函数、错误码与文案）

**Files:**

- Create: `packages/shared/src/schemas/refund.ts`
- Create: `packages/shared/src/schemas/reconciliation.ts`
- Create: `packages/shared/src/utils/refund.ts`
- Create: `packages/shared/test/refund.test.ts`
- Modify: `packages/shared/src/errors/error-codes.ts`
- Modify: `packages/shared/src/errors/message-keys.ts`
- Modify: `packages/shared/src/index.ts`
- Modify: `apps/server/src/common/i18n/messages.ts`

**Interfaces:**

- Produces: `refundRequestSchema` / `RefundRequest`、`refundStatusSchema` / `RefundStatus`、`refundResultSchema` / `RefundResult`、`refundableQuoteSchema` / `RefundableQuote`、`refundListQuerySchema`、`adminOrderListQuerySchema`
- Produces: `billEntrySchema` / `BillEntry`、`reconciliationDiscrepancyTypeSchema` / `ReconciliationDiscrepancyType`、`reconciliationQuerySchema`、`reconciliationRunResultSchema` / `ReconciliationRunResult`、`reconciliationReportSchema` / `ReconciliationReport`
- Produces: `calcRefundableAmountCents(input: RefundableAmountInput): number`、`calcPointsToDeduct(input: PointsDeductInput): number`、`calcRollbackDays(input: RollbackDaysInput): number`
- Produces: `ErrorCode.RefundNotFound | RefundAmountInvalid | RefundExceedsRefundable | RefundStatusInvalid | RefundChannelFailed | ReconcileBillInvalid | ReconcileRunNotFound`

- [ ] **Step 1: 写失败测试 `packages/shared/test/refund.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import {
  calcPointsToDeduct,
  calcRefundableAmountCents,
  calcRollbackDays,
} from '../src/utils/refund.js'

describe('calcRefundableAmountCents', () => {
  it('点卡按订单金额减去已退金额', () => {
    expect(
      calcRefundableAmountCents({
        productType: 'POINT_PACK',
        amountCents: 1000,
        refundedAmountCents: 300,
        durationDays: 0,
        expiresAt: null,
        now: new Date('2026-12-15T00:00:00Z'),
      }),
    ).toBe(700)
  })
  it('订阅按未使用天数向上取整比例，剩余 15/30 天可退一半', () => {
    const now = new Date('2026-12-15T00:00:00Z')
    const expiresAt = new Date('2026-12-30T00:00:00Z') // 剩余 15 天
    expect(
      calcRefundableAmountCents({
        productType: 'SUBSCRIPTION',
        amountCents: 3000,
        refundedAmountCents: 0,
        durationDays: 30,
        expiresAt,
        now,
      }),
    ).toBe(1500)
  })
  it('订阅已过期可退 0；已退金额会封顶', () => {
    const now = new Date('2026-12-15T00:00:00Z')
    expect(
      calcRefundableAmountCents({
        productType: 'SUBSCRIPTION',
        amountCents: 3000,
        refundedAmountCents: 0,
        durationDays: 30,
        expiresAt: new Date('2026-12-01T00:00:00Z'),
        now,
      }),
    ).toBe(0)
    expect(
      calcRefundableAmountCents({
        productType: 'POINT_PACK',
        amountCents: 1000,
        refundedAmountCents: 900,
        durationDays: 0,
        expiresAt: null,
        now,
      }),
    ).toBe(100)
  })
})

describe('calcPointsToDeduct', () => {
  it('按售价与积分配比折算并向下取整', () => {
    expect(
      calcPointsToDeduct({ refundAmountCents: 333, amountCents: 1000, pointsAmount: 1000 }),
    ).toBe(333)
  })
  it('订阅订单积分为 0 时不扣积分', () => {
    expect(
      calcPointsToDeduct({ refundAmountCents: 1500, amountCents: 3000, pointsAmount: 0 }),
    ).toBe(0)
  })
})

describe('calcRollbackDays', () => {
  it('按退款比例折算回退天数并向下取整', () => {
    expect(calcRollbackDays({ refundAmountCents: 1500, amountCents: 3000, durationDays: 30 })).toBe(
      15,
    )
    expect(calcRollbackDays({ refundAmountCents: 999, amountCents: 3000, durationDays: 30 })).toBe(
      9,
    )
  })
  it('退满全额回退全部天数', () => {
    expect(calcRollbackDays({ refundAmountCents: 3000, amountCents: 3000, durationDays: 30 })).toBe(
      30,
    )
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @repo/shared test refund`
Expected: FAIL，报错 `Cannot find module '../src/utils/refund.js'`

- [ ] **Step 3: 实现 `packages/shared/src/utils/refund.ts`**

三个纯函数，全部用 `Big` 且 `round(0, Big.roundDown)` 向下取整：`calcRefundableAmountCents` 对 `SUBSCRIPTION` 用 `ceil(剩余天数)`（`Math.ceil((expiresAt - now) / 86_400_000)`，钳制到 `[0, durationDays]`）乘 `amountCents / durationDays` 再减去 `refundedAmountCents`，结果钳到 `[0, amountCents - refundedAmountCents]`；`POINT_PACK` 直接 `amountCents - refundedAmountCents`。`calcPointsToDeduct` = `refundAmountCents * pointsAmount / amountCents` 向下取整。`calcRollbackDays` = `refundAmountCents * durationDays / amountCents` 向下取整。导入路径带 `.js`。

- [ ] **Step 4: 写 DTO 与错误码**

`packages/shared/src/schemas/refund.ts` 导出 `refundStatusSchema = z.enum(['PROCESSING','SUCCESS','FAILED'])`、`refundRequestSchema = z.object({ orderNo: z.string().min(1), refundAmountCents: z.number().int().positive(), reason: z.string().trim().min(1).max(200), idempotencyKey: z.string().min(8).max(64) })`、`refundResultSchema = z.object({ refundNo: z.string(), orderNo: z.string(), refundAmountCents: z.number().int(), status: refundStatusSchema, orderStatus: orderStatusSchema, deductedPoints: z.number().int().nonnegative(), subscriptionExpiresAt: z.string().nullable() })`、`refundableQuoteSchema = z.object({ orderNo: z.string(), productType: productTypeSchema, refundedAmountCents: z.number().int().nonnegative(), refundableAmountCents: z.number().int().nonnegative(), pointsBalance: z.number().int().nonnegative(), requiredPoints: z.number().int().nonnegative(), subscriptionExpiresAt: z.string().nullable() })`、`refundListQuerySchema = paginationQuerySchema.extend({ orderNo: z.string().optional() })`。同一文件再导出 `adminOrderListQuerySchema = paginationQuerySchema.extend({ orderNo: z.string().optional(), status: orderStatusSchema.optional() })`（管理端订单列表用）。

`packages/shared/src/schemas/reconciliation.ts` 导出 `billEntrySchema = z.object({ outTradeNo: z.string().min(1), tradeNo: z.string().min(1), totalAmountYuan: z.string().regex(/^\d+\.\d{2}$/), tradeStatus: z.string().min(1), paidAt: z.string().nullable() })`、`reconciliationDiscrepancyTypeSchema = z.enum(['LOCAL_MISSING','CHANNEL_MISSING','AMOUNT_MISMATCH'])`、`reconciliationQuerySchema = paginationQuerySchema.extend({ billDate: z.string().optional(), type: reconciliationDiscrepancyTypeSchema.optional() })`、`reconciliationRunResultSchema = z.object({ runId: z.string(), billDate: z.string(), billEntryCount: z.number().int(), localRecordCount: z.number().int(), discrepancyCount: z.number().int(), byType: z.record(reconciliationDiscrepancyTypeSchema, z.number().int()) })`、`reconciliationReportSchema = z.object({ runId: z.string(), billDate: z.string(), items: z.array(z.object({ id: z.string(), type: reconciliationDiscrepancyTypeSchema, orderNo: z.string(), localAmountCents: z.number().int().nullable(), channelAmountCents: z.number().int().nullable(), tradeNo: z.string().nullable() })) })`。

`productTypeSchema` 已存在于 `packages/shared/src/schemas/product.ts`，直接复用，不要重复定义。

错误码新增：`RefundNotFound: 'REFUND_NOT_FOUND'`、`RefundAmountInvalid: 'REFUND_AMOUNT_INVALID'`、`RefundExceedsRefundable: 'REFUND_EXCEEDS_REFUNDABLE'`、`RefundStatusInvalid: 'REFUND_STATUS_INVALID'`、`RefundChannelFailed: 'REFUND_CHANNEL_FAILED'`、`ReconcileBillInvalid: 'RECONCILE_BILL_INVALID'`、`ReconcileRunNotFound: 'RECONCILE_RUN_NOT_FOUND'`；MessageKey 对应 `refund.error.not_found`、`refund.error.amount_invalid`、`refund.error.exceeds_refundable`、`refund.error.status_invalid`、`refund.error.channel_failed`、`reconcile.error.bill_invalid`、`reconcile.error.run_not_found`。同时把这 7 个 Key 的中英文案补进 `apps/server/src/common/i18n/messages.ts`，并在 `packages/shared/src/index.ts` 导出新文件。

- [ ] **Step 5: 跑测试与类型检查**

Run: `pnpm --filter @repo/shared test && pnpm --filter @repo/shared typecheck`
Expected: 全部 PASS，无类型错误

- [ ] **Step 6: 提交**

```bash
git add packages/shared/src/schemas/refund.ts packages/shared/src/schemas/reconciliation.ts packages/shared/src/utils/refund.ts packages/shared/src/errors packages/shared/src/index.ts packages/shared/test/refund.test.ts apps/server/src/common/i18n/messages.ts
git commit -m "feat(shared): 新增退款与对账契约、比例换算纯函数及错误码"
```

---

### Task 2: 数据模型（users.role、refund_records 幂等键、对账两张表）

**Files:**

- Modify: `packages/db/src/schema/users.ts`
- Modify: `packages/db/src/schema/refund-records.ts`
- Create: `packages/db/src/schema/reconciliation-runs.ts`
- Create: `packages/db/src/schema/reconciliation-discrepancies.ts`
- Modify: `packages/db/src/schema/enums.ts`
- Modify: `packages/db/src/schema/index.ts`
- Create: `packages/db/drizzle/<生成时间>_phase4_refund_reconciliation.sql`（由 `db:generate` 生成，禁止手写）

**Interfaces:**

- Produces: `users.role`（`'USER' | 'ADMIN'`，默认 `USER`）
- Produces: `refundRecords.idempotencyKey`（唯一）
- Produces: `reconciliationRuns`、`reconciliationDiscrepancies` 表与 `userRoleEnum`、`reconciliationStatusEnum`

- [ ] **Step 1: 修改 schema 并生成迁移**

`users.ts` 增加 `role: userRoleEnum('role').notNull().default('USER')` 并写中文注释「用户角色：USER 普通用户，ADMIN 管理员（管理后台退款与对账）」；`enums.ts` 增加 `userRoleEnum = pgEnum('user_role', ['USER','ADMIN'])`、`reconciliationStatusEnum = pgEnum('reconciliation_status', ['RUNNING','SUCCEEDED','FAILED'])`；`refund-records.ts` 增加 `idempotencyKey: text('idempotency_key').notNull()` 与唯一索引 `uniqueIndex('refund_records_idem_uq').on(table.idempotencyKey)`，注释写明「前端幂等键，重复提交复用同一退款结果」。新增 `reconciliation-runs.ts`：`id` uuid 主键、`billDate` text（`YYYY-MM-DD`）唯一、`status` reconciliationStatusEnum 默认 `RUNNING`、`billEntryCount`/`localRecordCount`/`discrepancyCount` int 默认 0、`createdAt`/`updatedAt`。新增 `reconciliation-discrepancies.ts`：`id` uuid 主键、`runId` uuid 外键 -> reconciliation_runs.id、`type` text（取值见 shared 枚举，用 `text` + 应用层 zod 校验，避免改枚举还要迁移）、`orderNo` text、`localAmountCents` bigint 可空、`channelAmountCents` bigint 可空、`tradeNo` text 可空、`createdAt`；联合索引 `(runId, type)`。所有字段写中文注释。`schema/index.ts` 追加导出。

- [ ] **Step 2: 生成并执行迁移**

Run: `pnpm --filter @repo/db db:generate && pnpm --filter @repo/db db:migrate`
Expected: 生成一个含 `ALTER TABLE users ADD COLUMN role`、`ALTER TABLE refund_records ADD COLUMN idempotency_key`、两张 `CREATE TABLE` 的 SQL 文件；迁移执行成功

- [ ] **Step 3: 验证迁移结果**

Run: `docker exec mono-starter-postgres psql -U postgres -d mono_starter -c "\d users" -c "\d refund_records" -c "\d reconciliation_discrepancies"`
Expected: `users.role` 默认 `'USER'::user_role`、`refund_records.idempotency_key` 非空且有唯一索引、两张新表存在

- [ ] **Step 4: 提交**

```bash
git add packages/db/src/schema packages/db/drizzle
git commit -m "feat(db): 新增用户角色、退款幂等键与对账表结构"
```

---

### Task 3: 退款仓储（可退额度计算、扣积分、订阅回退、订单终态）

**Files:**

- Create: `apps/server/src/modules/refunds/refunds.repository.ts`
- Create: `apps/server/test/refunds.repository.test.ts`
- Modify: `apps/server/src/modules/auth/auth.ts`（`user.additionalFields.role`）
- Modify: `apps/server/src/modules/auth/auth.service.ts`（`SessionUser` 暴露 `role`）

**Interfaces:**

- Consumes: Task 2 的 `users.role`、`refundRecords.idempotencyKey`、`reconciliation*` 不涉及
- Consumes: `calcPointsToDeduct`、`calcRollbackDays`、`calcRefundableAmountCents`（Task 1）
- Produces: `RefundsRepository.quote(orderNo): Promise<RefundableQuote>`、`RefundsRepository.beginRefund(input: BeginRefundInput): Promise<BeginRefundOutcome>`、`RefundsRepository.finishRefund(input: FinishRefundInput): Promise<RefundResult>`、`RefundsRepository.failAndRollback(refundNo: string): Promise<void>`、`RefundsRepository.findByIdempotencyKey(key: string): Promise<RefundResult | null>`

- [ ] **Step 1: 让 `SessionUser` 带上 `role`**

`apps/server/src/modules/auth/auth.ts` 增加：

```ts
user: {
  modelName: 'users',
  additionalFields: { role: { type: 'string', defaultValue: 'USER', input: false } },
},
```

`auth.service.ts` 的 `SessionUser` 类型加 `role: 'USER' | 'ADMIN'`，并把 `getSession` 返回值里的 `role` 透出（缺失时按 `'USER'` 兜底）。这一步不写新测试，由 Step 2 的仓储测试与 Task 4 的 Guard 测试间接覆盖。

- [ ] **Step 2: 写失败测试 `apps/server/test/refunds.repository.test.ts`**

用真实 `db` 吗？不。仓储直接依赖 `db` 单例，无法注入替身，因此本文件只测**纯决策函数**：把「剩余可退额度、应扣积分、是否允许退款」抽成仓储内导出的纯函数 `planRefund(input: RefundPlanInput): RefundPlan`，测试它：

```ts
import { describe, expect, it } from 'vitest'
import { planRefund } from '../src/modules/refunds/refunds.repository.js'

describe('planRefund', () => {
  it('点卡部分退款按比例扣积分', () => {
    const plan = planRefund({
      productType: 'POINT_PACK',
      amountCents: 1000,
      refundedAmountCents: 0,
      pointsAmount: 1000,
      balance: 1000,
      durationDays: 0,
      expiresAt: null,
      refundAmountCents: 400,
      now: new Date(),
    })
    expect(plan).toEqual({ ok: true, deductedPoints: 400, rollbackDays: 0 })
  })
  it('超过可退额度直接拒绝', () => {
    const plan = planRefund({
      productType: 'POINT_PACK',
      amountCents: 1000,
      refundedAmountCents: 800,
      pointsAmount: 1000,
      balance: 1000,
      durationDays: 0,
      expiresAt: null,
      refundAmountCents: 300,
      now: new Date(),
    })
    expect(plan.ok).toBe(false)
  })
  it('余额不足以扣回时拒绝退款', () => {
    const plan = planRefund({
      productType: 'POINT_PACK',
      amountCents: 1000,
      refundedAmountCents: 0,
      pointsAmount: 1000,
      balance: 100,
      durationDays: 0,
      expiresAt: null,
      refundAmountCents: 400,
      now: new Date(),
    })
    expect(plan.ok).toBe(false)
  })
  it('订阅按比例回退天数', () => {
    const plan = planRefund({
      productType: 'SUBSCRIPTION',
      amountCents: 3000,
      refundedAmountCents: 0,
      pointsAmount: 0,
      balance: 0,
      durationDays: 30,
      expiresAt: new Date(Date.now() + 20 * 86_400_000),
      refundAmountCents: 1500,
      now: new Date(),
    })
    expect(plan).toEqual({ ok: true, deductedPoints: 0, rollbackDays: 15 })
  })
})
```

- [ ] **Step 3: 跑测试确认失败**

Run: `pnpm --filter @repo/server test refunds.repository`
Expected: FAIL，`planRefund is not a function` 或模块不存在

- [ ] **Step 4: 实现仓储**

`planRefund` 返回 `{ ok: true, deductedPoints, rollbackDays } | { ok: false, reason: 'EXCEEDS' | 'INSUFFICIENT_POINTS' }`：先用 `calcRefundableAmountCents` 比较 `refundAmountCents`（`EXCEEDS`），再用 `calcPointsToDeduct` 与 `balance` 比较（`INSUFFICIENT_POINTS`），最后 `calcRollbackDays`。

`beginRefund(input: { orderNo; refundAmountCents; reason; idempotencyKey; refundNo })` 在单事务内按固定顺序执行：`orders` 行锁 → 校验 `status` 属于 `PAID`/`PARTIALLY_REFUNDED`（否则 `RefundStatusInvalid`，409）→ 聚合 `refund_records` 中 `status = 'SUCCESS'` 的金额得 `refundedAmountCents` → 读 `products` 与 `wallets` 行锁（钱包不存在则惰性建户）→ `planRefund` 失败时按 `reason` 抛 `RefundExceedsRefundable` 或 `InsufficientBalance`（409）→ 写 `refund_records`（`status: 'PROCESSING'`，`idempotencyKey` 冲突时抛 `RefundChannelFailed` 之外的唯一约束错误，由上层按幂等键回查）→ 扣积分写 `wallet_transactions(type: 'REFUND_DEDUCT', amount: -deductedPoints, refNo: refundNo)` → 订阅单按 `rollbackDays` 回退 `wallets.subscriptionExpiresAt = max(now, expiresAt - rollbackDays)` 并 `version + 1` → 返回 `{ kind: 'processing', deductedPoints, rollbackDays }`。积分扣减与账本使用 `big.js` 计算 `balanceBefore/After`，余额不足不允许写负数。

`finishRefund({ refundNo, channelSuccess })`：订单行锁 → 累计成功退款额 → `status = 累计 === amountCents ? 'REFUNDED' : 'PARTIALLY_REFUNDED'` → 更新 `refund_records.status = 'SUCCESS'` → 返回 `RefundResult`。`failAndRollback(refundNo)`：订单行锁 → 读该退款单对应的 `REFUND_DEDUCT` 账本 → 钱包行锁加回等额积分（`type: 'ADMIN_ADJUST'`，`refNo: `${refundNo}:rollback``）→ 订阅按 `rollbackDays` 反向加回 → `refund_records.status = 'FAILED'`。`findByIdempotencyKey` 按唯一键回查并组装 `RefundResult`（订单状态取当前订单状态）。

- [ ] **Step 5: 跑测试**

Run: `pnpm --filter @repo/server test refunds.repository`
Expected: 4 个用例全部 PASS

- [ ] **Step 6: 提交**

```bash
git add apps/server/src/modules/refunds/refunds.repository.ts apps/server/test/refunds.repository.test.ts apps/server/src/modules/auth
git commit -m "feat(server): 退款仓储支持额度校验、积分扣回与订阅天数回退"
```

---

### Task 4: 渠道退款与退款服务（超时判定、幂等、状态机）

**Files:**

- Modify: `apps/server/src/modules/payments/alipay.service.ts`
- Create: `apps/server/src/modules/refunds/refunds.service.ts`
- Create: `apps/server/src/modules/refunds/refunds.module.ts`
- Create: `apps/server/test/refunds.service.test.ts`

**Interfaces:**

- Consumes: `RefundsRepository`（Task 3）、`OrderNoService.next('RF')`、`RedisLockService.acquireWithRetry(key, ttlMs)` + `release(key, token)`
- Produces: `AlipayService.refundTrade(input: { orderNo; refundNo; refundAmountCents }): Promise<TradeRefundResult>`、`AlipayService.queryRefund(input: { orderNo; refundNo }): Promise<RefundQueryResult>`
- Produces: `RefundsService.refund(input: RefundRequest): Promise<RefundResult>`、`RefundsService.quote(orderNo: string): Promise<RefundableQuote>`

- [ ] **Step 1: 扩展 `AlipayService`**

新增 `refundTrade`（`alipay.trade.refund`，`bizContent: { out_trade_no, out_request_no: refundNo, refund_amount: centsToYuan(refundAmountCents) }`，`validateSign: true`，返回 `{ code, msg, subCode?, tradeNo? }`）与 `queryRefund`（`alipay.trade.fastpay.refund.query`，`bizContent: { out_trade_no, out_request_no }`，返回 `{ code, msg, subCode?, refundStatus? }`）。两者都用 `sdk.exec(..., { validateSign: true })`，签名参数与现有 `queryTrade` 完全同构。

- [ ] **Step 2: 写失败测试 `apps/server/test/refunds.service.test.ts`**

用替身注入（`RefundsRepository` 用 `vi.fn()` 对象、`AlipayService` 用 `{ refundTrade: vi.fn(), queryRefund: vi.fn() }`、`OrderNoService` 用 `{ next: vi.fn(async () => 'RF20261215000001') }`、`RedisLockService` 用 `{ acquireWithRetry: vi.fn(async () => 'token'), release: vi.fn(async () => undefined) }`）。用例：

1. 渠道返回 `code === '10000'` → 调用 `finishRefund({ channelSuccess: true })`，返回 `status: 'SUCCESS'`。
2. 渠道抛错且 `queryRefund` 返回 `refundStatus: 'REFUND_SUCCESS'` → 仍按成功 `finishRefund({ channelSuccess: true })`，不调用 `failAndRollback`。
3. 渠道抛错且 `queryRefund` 抛错或返回非成功状态 → 调用 `failAndRollback(refundNo)` 并抛 `BusinessException(ErrorCode.RefundChannelFailed, ..., BAD_GATEWAY)`。
4. `beginRefund` 抛 `BusinessException`（额度不足）→ 不调用渠道、不调用 `failAndRollback`，原样抛出。
5. `findByIdempotencyKey` 命中 → 直接返回已有结果，不生成新的 `refundNo`、不调用渠道。

- [ ] **Step 3: 跑测试确认失败**

Run: `pnpm --filter @repo/server test refunds.service`
Expected: FAIL，`RefundsService` 不存在

- [ ] **Step 4: 实现 `RefundsService`**

`refund(input)`：先 `findByIdempotencyKey` 命中即返回；否则 `orderNoService.next('RF')` 生成 `refundNo`；`beginRefund` 落库与扣减；随后用 `redisLockService.acquireWithRetry('lock:refund:' + input.orderNo, 10_000)` 取锁（取不到抛 `RefundStatusInvalid` 409），在 `try/finally` 里调 `alipayService.refundTrade`，`finally` 中 `release`。渠道成功 → `finishRefund({ channelSuccess: true })`。渠道异常 → `queryRefund` 判定：`refundStatus === 'REFUND_SUCCESS'` 视为成功，否则 `failAndRollback` 后抛 `RefundChannelFailed`（`HttpStatus.BAD_GATEWAY`）。`quote(orderNo)` 直接读订单/商品/钱包与已退金额，用 `calcRefundableAmountCents` 与 `calcPointsToDeduct` 组装 `RefundableQuote`（`requiredPoints` 取「退满可退额度所需积分」，`subscriptionExpiresAt` 取钱包当前值）。`refunds.module.ts` 注册 controller（Task 5 实现前先不注册）与 service/repository，导出 `RefundsService`。

- [ ] **Step 5: 跑测试**

Run: `pnpm --filter @repo/server test refunds.service`
Expected: 5 个用例全部 PASS

- [ ] **Step 6: 提交**

```bash
git add apps/server/src/modules/payments/alipay.service.ts apps/server/src/modules/refunds apps/server/test/refunds.service.test.ts
git commit -m "feat(server): 退款服务接入渠道退款与超时结果判定"
```

---

### Task 5: 管理端退款接口与管理员守卫

**Files:**

- Create: `apps/server/src/common/guards/admin.guard.ts`
- Create: `apps/server/src/modules/refunds/refunds.controller.ts`
- Create: `apps/server/test/admin.guard.test.ts`
- Create: `apps/server/test/integration/refund-flow.integration.test.ts`
- Modify: `apps/server/src/modules/orders/orders.repository.ts`（新增 `listForAdmin`）
- Modify: `apps/server/src/modules/refunds/refunds.module.ts`
- Modify: `apps/server/src/app.module.ts`（如需注册模块）

**Interfaces:**

- Consumes: `RefundsService.refund` / `quote`（Task 4）、`SessionGuard`、`CurrentUser`
- Produces: `POST /api/admin/refunds`、`GET /api/admin/refunds?orderNo=&page=&pageSize=`、`GET /api/admin/orders?orderNo=&status=&page=&pageSize=`、`GET /api/admin/orders/:orderNo/refundable`
- Produces: `AdminGuard`（`SessionGuard` 通过后校验 `request.user.role === 'ADMIN'`，否则 `403 FORBIDDEN`）

- [ ] **Step 1: 写失败测试 `apps/server/test/admin.guard.test.ts`**

替身 `AuthService.getSession` 分别返回 `null`、`{ role: 'USER' }`、`{ role: 'ADMIN' }`，断言：`null` 抛 `UNAUTHORIZED`、`USER` 抛 `FORBIDDEN`、`ADMIN` 返回 `true` 并把用户挂到 request 上。

- [ ] **Step 2: 跑测试确认失败 → 实现 `AdminGuard`**

Run: `pnpm --filter @repo/server test admin.guard`
Expected: FAIL（模块不存在）；实现后 PASS

- [ ] **Step 3: 实现控制器**

`refunds.controller.ts` 用 `@Controller('api/admin/refunds')` + `@UseGuards(AdminGuard)`：`@Post()` 接 `@Body(new ZodValidationPipe(refundRequestSchema))` 与 `@CurrentUser()`，返回 `RefundsService.refund`；`@Get()` 用 `refundListQuerySchema` 分页查退款单；另起 `@Controller('api/admin/orders')`：`@Get()` 用 `adminOrderListQuerySchema` 分页返回订单列表（经 `OrdersRepository.listForAdmin`，每项为 `orderNo`/`userEmail`/`productNameKey`/`amountCents`/`status`/`paidAt`/`createdAt`/`refundedAmountCents`），`@Get(':orderNo/refundable')` 返回 `RefundableQuote`。所有返回值交给全局信封，不要手动包 `{ code }`。

- [ ] **Step 4: 写集成测试 `apps/server/test/integration/refund-flow.integration.test.ts`**

复用 `fixtures.ts` 的数据库隔离夹具，直接调 `RefundsRepository`（绕过渠道，用 `vi.fn()` 伪装 `AlipayService`）：用例 ① 同一订单并发两次 400 分退款，第二笔被拒且 `wallet_transactions` 只有 1 条 `REFUND_DEDUCT`；② 同一 `idempotencyKey` 重复调用只产生 1 条退款单；③ 订阅订单退 1500/3000 后 `subscription_expires_at` 恰好回退 15 天；④ 余额 100 时退 400 分被拒且订单状态不变。

- [ ] **Step 5: 跑集成测试**

Run: `pnpm --filter @repo/server test:integration`
Expected: 原有 6 个用例 + 新增 4 个用例全部 PASS

- [ ] **Step 6: 提交**

```bash
git add apps/server/src/common/guards/admin.guard.ts apps/server/src/modules/refunds apps/server/test/admin.guard.test.ts apps/server/test/integration/refund-flow.integration.test.ts apps/server/src/app.module.ts
git commit -m "feat(server): 新增管理员守卫与退款接口，补齐并发与幂等集成测试"
```

---

### Task 6: 对账账单（模拟账单生成与 CSV 解析）

**Files:**

- Create: `apps/server/src/modules/reconciliation/bill/mock-bill.factory.ts`
- Create: `apps/server/src/modules/reconciliation/bill/bill-parser.ts`
- Create: `apps/server/test/bill-parser.test.ts`
- Modify: `apps/server/package.json`（`pnpm add --save-exact papaparse`，`-D @types/papaparse`）

**Interfaces:**

- Consumes: `billEntrySchema`（Task 1）
- Produces: `buildMockBillCsv(input: MockBillInput): string`、`parseAlipayBillCsv(csv: string): BillEntry[]`、`MockBillInput = { entries: BillEntry[]; perturbations?: { dropOutTradeNos?: string[]; extraEntries?: BillEntry[]; amountOverride?: Record<string, string> } }`

- [ ] **Step 1: 装依赖**

Run: `pnpm --filter @repo/server add --save-exact papaparse && pnpm --filter @repo/server add -D --save-exact @types/papaparse`
Expected: `apps/server/package.json` 出现精确版本，无 `^`

- [ ] **Step 2: 写失败测试 `apps/server/test/bill-parser.test.ts`**

用例：① 生成的 CSV 含支付宝账单表头 `out_trade_no,trade_no,total_amount,trade_status` 并能被 `parseAlipayBillCsv` 还原成相同 `BillEntry[]`；② `perturbations.dropOutTradeNos` 会去掉对应行（用于制造「渠道无单」）；③ `extraEntries` 追加的行能被解析出（用于制造「本地漏单」）；④ `amountOverride` 改写的金额是两位小数字符串；⑤ 解析非法行（金额非 `\d+\.\d{2}`）时抛 `BusinessException(ErrorCode.ReconcileBillInvalid, ..., 422)`。

- [ ] **Step 3: 跑测试确认失败 → 实现**

Run: `pnpm --filter @repo/server test bill-parser`
Expected: 先 FAIL，实现后 PASS。`parseAlipayBillCsv` 用 `Papa.parse(csv, { header: true, skipEmptyLines: true })`，逐行 `billEntrySchema.safeParse`，任一失败即抛 `ReconcileBillInvalid`（带行号）。

- [ ] **Step 4: 提交**

```bash
git add apps/server/src/modules/reconciliation/bill apps/server/test/bill-parser.test.ts apps/server/package.json pnpm-lock.yaml
git commit -m "feat(server): 新增支付宝账单 CSV 解析与本地模拟账单生成器"
```

---

### Task 7: 对账差异识别与报表接口

**Files:**

- Create: `apps/server/src/modules/reconciliation/reconciliation.repository.ts`
- Create: `apps/server/src/modules/reconciliation/reconciliation.service.ts`
- Create: `apps/server/src/modules/reconciliation/reconciliation.controller.ts`
- Create: `apps/server/src/modules/reconciliation/reconciliation.module.ts`
- Create: `apps/server/test/reconciliation.service.test.ts`

**Interfaces:**

- Consumes: `parseAlipayBillCsv`、`buildMockBillCsv`（Task 6）、`AdminGuard`（Task 5）、`money` 工具
- Produces: `ReconciliationService.run(input: { billDate: string; source: 'MOCK' }): Promise<ReconciliationRunResult>`、`ReconciliationService.listDiscrepancies(query): Promise<Paginated<...>>`
- Produces: `POST /api/admin/reconciliation/run`、`GET /api/admin/reconciliation/discrepancies`

- [ ] **Step 1: 写失败测试 `apps/server/test/reconciliation.service.test.ts`**

把比对逻辑抽成纯函数 `compareBillWithLocal(input: { bill: BillEntry[]; local: LocalPaymentSnapshot[] }): Discrepancy[]`（`LocalPaymentSnapshot = { orderNo; amountCents; tradeNo; status }`），用替身仓储跑服务。用例：① 账单有 `TRADE_SUCCESS` 但本地无成功记录 → 1 条 `LOCAL_MISSING`；② 本地成功但账单缺失 → 1 条 `CHANNEL_MISSING`；③ 金额不一致 → 1 条 `AMOUNT_MISMATCH` 且同时带两侧金额（分）；④ 完全一致 → 0 条；⑤ `run()` 落库后 `byType` 计数正确、`discrepancyCount` 等于 `items.length`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @repo/server test reconciliation.service`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现服务与仓储**

`compareBillWithLocal` 以 `outTradeNo` 为键做双向外连接；「本地漏单」判定为账单 `tradeStatus` 属于 `TRADE_SUCCESS`/`TRADE_FINISHED` 且本地无 `SUCCESS` 记录；「渠道无单」为本地 `SUCCESS` 且账单无该单；「金额不一致」为两侧都有但 `yuanToCents(totalAmountYuan) !== local.amountCents`。`run()`：`MOCK` 来源先查当日 `payment_records` 成功记录生成账单（`buildMockBillCsv` 不带扰动），再解析回来走同一比对；写 `reconciliation_runs`（`SUCCEEDED` + 三个计数）与 `reconciliation_discrepancies`；异常时把 run 置 `FAILED` 后原样抛。`listDiscrepancies` 按 `runId`/`type` 分页查询，返回 `Paginated`。控制器挂 `AdminGuard`，`run` 的入参用 `z.object({ billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), source: z.enum(['MOCK']) })` 校验。

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter @repo/server test reconciliation.service`
Expected: 5 个用例 PASS

- [ ] **Step 5: 提交**

```bash
git add apps/server/src/modules/reconciliation apps/server/test/reconciliation.service.test.ts
git commit -m "feat(server): 对账差异识别（漏单/无单/金额不一致）与报表接口"
```

---

### Task 8: 每日对账定时任务

**Files:**

- Create: `apps/server/src/modules/reconciliation/jobs/reconciliation-job.constants.ts`
- Create: `apps/server/src/modules/reconciliation/jobs/reconciliation.worker.ts`
- Create: `apps/server/src/modules/reconciliation/jobs/reconciliation-worker.module.ts`
- Create: `apps/server/test/reconciliation.worker.test.ts`
- Modify: `apps/server/src/modules/reconciliation/reconciliation.module.ts`（提供 `enqueueDailyJob()`）

**Interfaces:**

- Consumes: `JobQueueService`、`ReconciliationService.run`
- Produces: `RECONCILIATION_QUEUE_NAME = 'reconciliation'`、`RECONCILIATION_JOB.Daily = 'daily-reconcile'`、`enqueueDailyJob()` 使用 `repeat: { pattern: '0 2 * * *', tz: 'Asia/Shanghai' }`

- [ ] **Step 1: 写失败测试 `apps/server/test/reconciliation.worker.test.ts`**

替身 `ReconciliationService.run` 调用处理器，断言：① 收到 `daily-reconcile` 时用「昨天（Asia/Shanghai）」的 `YYYY-MM-DD` 与 `source: 'MOCK'` 调用；② 其他任务名直接忽略且不调用；③ `run` 抛错时错误向上冒泡（交给 BullMQ 记录失败，不吞）。

- [ ] **Step 2: 跑测试确认失败 → 实现**

Run: `pnpm --filter @repo/server test reconciliation.worker`
Expected: 先 FAIL，实现后 PASS。worker 在 `onModuleInit` 里 `jobQueueService.start(RECONCILIATION_QUEUE_NAME, handler)`，`enqueueDailyJob()` 用固定 `jobId: 'reconcile-daily'` 避免重复注册。

- [ ] **Step 3: 提交**

```bash
git add apps/server/src/modules/reconciliation/jobs apps/server/src/modules/reconciliation/reconciliation.module.ts apps/server/test/reconciliation.worker.test.ts
git commit -m "feat(server): 每日 2 点自动对账定时任务"
```

---

### Task 9: 前端管理员门禁、订单列表与退款页

**Files:**

- Create: `apps/web/src/routes/_authenticated/admin.tsx`
- Create: `apps/web/src/routes/_authenticated/admin/orders.tsx`
- Create: `apps/web/src/routes/_authenticated/admin/refunds.tsx`
- Create: `apps/web/src/features/admin/orders/api.ts`
- Create: `apps/web/src/features/admin/orders/order-table.tsx`
- Create: `apps/web/src/features/admin/refunds/api.ts`
- Create: `apps/web/src/features/admin/refunds/refund-table.tsx`
- Create: `apps/web/src/features/admin/refunds/refund-dialog.tsx`
- Create: `apps/web/src/features/admin/admin-guard.ts`
- Create: `apps/web/test/admin-guard.test.ts`
- Modify: `apps/web/src/i18n/locales/zh-CN.ts`、`en-US.ts`
- Modify: `apps/web/package.json`（`pnpm add --save-exact @tanstack/react-table`）

**Interfaces:**

- Consumes: `POST /api/admin/refunds`、`GET /api/admin/refunds`、`GET /api/admin/orders`、`GET /api/admin/orders/:orderNo/refundable`
- Produces: `canAccessAdmin(user: { role?: string } | null): boolean`（纯函数，便于测试）
- Produces: `AdminOrderRow`（与 Task 5 列表返回字段一一对应）

- [ ] **Step 1: 装依赖**

Run: `pnpm --filter @repo/web add --save-exact @tanstack/react-table`
Expected: 精确版本写入 `apps/web/package.json`

- [ ] **Step 2: 写失败测试 `apps/web/test/admin-guard.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import { canAccessAdmin } from '@/features/admin/admin-guard'

describe('canAccessAdmin', () => {
  it('仅 ADMIN 放行', () => {
    expect(canAccessAdmin({ role: 'ADMIN' })).toBe(true)
    expect(canAccessAdmin({ role: 'USER' })).toBe(false)
    expect(canAccessAdmin({})).toBe(false)
    expect(canAccessAdmin(null)).toBe(false)
  })
})
```

- [ ] **Step 3: 跑测试确认失败 → 实现门禁**

Run: `pnpm --filter @repo/web test admin-guard`
Expected: 先 FAIL，实现 `canAccessAdmin` 后 PASS。`admin.tsx` 在 `beforeLoad` 里 `authClient.getSession()`，`!canAccessAdmin(data?.user ?? null)` 时 `throw redirect({ to: '/' })`。

- [ ] **Step 4: 实现订单列表页（退款的自然入口）**

`features/admin/orders/api.ts`：`getAdminOrdersApi(query: AdminOrderListQuery)` 返回 `Paginated<AdminOrderRow>`。`admin/orders.tsx`：`@tanstack/react-table` 展示 `订单号 / 用户 / 商品 / 金额 / 状态 / 支付时间 / 已退金额`，金额用 `centsToYuan` 显示 `¥x.xx`；顶部筛选条（订单号输入 + 状态下拉，取 `orderStatusSchema` 的枚举，文案走 `order.status.*`）+ 上一页/下一页；仅 `status === 'PAID' || status === 'PARTIALLY_REFUNDED'` 的行显示「退款」按钮，点击后把该行 `orderNo` 带入 `refund-dialog`。分页状态用 `useState`，查询走 `useQuery`（全局 `staleTime: 0` 已保证切回即刷新）。

- [ ] **Step 5: 实现退款弹窗与退款记录页**

`features/admin/refunds/api.ts`：`postRefundApi(input: RefundRequest)`、`getRefundableApi(orderNo)`、`getRefundsApi(query)`（复用 `apiGet/apiPost`，不新增缓存配置）。`refund-dialog.tsx`：入参 `orderNo`，打开时查 `refundable` 展示可退金额 / 需扣积分 / 当前余额；金额默认填「可退额度」，受控 state + `refundRequestSchema` 校验，`idempotencyKey` 复用 `useIdempotencyKey`；提交成功后 `toast.success`、关闭弹窗、`invalidateQueries` 刷新订单列表与退款记录。`admin/refunds.tsx`：支持从订单列表带入 `orderNo`（search 参数），也保留手输订单号查询；`refund-table.tsx` 展示 `退款单号 / 订单号 / 金额 / 状态 / 创建时间` 并分页。i18n 新增 `admin.order.*`、`admin.refund.*`、`admin.common.*`（中英同步）。

- [ ] **Step 6: 跑测试与检查**

Run: `pnpm --filter @repo/web test && pnpm --filter @repo/web typecheck`
Expected: 全部 PASS

- [ ] **Step 7: 提交**

```bash
git add apps/web/src/routes/_authenticated/admin.tsx apps/web/src/routes/_authenticated/admin apps/web/src/features/admin apps/web/test/admin-guard.test.ts apps/web/src/i18n apps/web/package.json pnpm-lock.yaml
git commit -m "feat(web): 新增管理员门禁、订单列表与退款操作页"
```

---

### Task 10: 前端对账报表页（Table + Recharts）

**Files:**

- Create: `apps/web/src/routes/_authenticated/admin/reconciliation.tsx`
- Create: `apps/web/src/features/admin/reconciliation/api.ts`
- Create: `apps/web/src/features/admin/reconciliation/discrepancy-chart.tsx`
- Create: `apps/web/src/features/admin/reconciliation/discrepancy-table.tsx`
- Create: `apps/web/test/reconciliation-chart.test.ts`
- Modify: `apps/web/src/i18n/locales/zh-CN.ts`、`en-US.ts`
- Modify: `apps/web/package.json`（`pnpm add --save-exact recharts`）

**Interfaces:**

- Consumes: `POST /api/admin/reconciliation/run`、`GET /api/admin/reconciliation/discrepancies`
- Produces: `toChartData(byType: Record<ReconciliationDiscrepancyType, number>): Array<{ type: ReconciliationDiscrepancyType; label: string; count: number }>`（纯函数）

- [ ] **Step 1: 装依赖**

Run: `pnpm --filter @repo/web add --save-exact recharts`
Expected: 精确版本写入

- [ ] **Step 2: 写失败测试 `apps/web/test/reconciliation-chart.test.ts`**

断言 `toChartData` 固定返回三类且缺失类型补 0、顺序为 `LOCAL_MISSING / CHANNEL_MISSING / AMOUNT_MISMATCH`、`label` 用 i18n key（`reconcile.type.*`）。

- [ ] **Step 3: 跑测试确认失败 → 实现图表数据函数**

Run: `pnpm --filter @repo/web test reconciliation-chart`
Expected: 先 FAIL，实现后 PASS

- [ ] **Step 4: 实现对账页**

`reconciliation.tsx`：顶部「触发对账」按钮（默认账单日期为昨天）→ 调用 `run` → 展示 `ReconciliationRunResult` 卡片（账单条数 / 本地条数 / 差异数）；下方 `discrepancy-chart.tsx` 用 Recharts `BarChart` 画三类差异数量（数据来自 `toChartData`）；`discrepancy-table.tsx` 用 `@tanstack/react-table` 展示 `类型 / 订单号 / 本地金额 / 渠道金额 / 交易号`，金额用 `centsToYuan` 显示 `¥x.xx`，空值显示 `—`。i18n 新增 `admin.reconcile.*` 与 `reconcile.type.*`（中英同步）。

- [ ] **Step 5: 跑测试与检查**

Run: `pnpm --filter @repo/web test && pnpm --filter @repo/web typecheck`
Expected: 全部 PASS

- [ ] **Step 6: 提交**

```bash
git add apps/web/src/routes/_authenticated/admin/reconciliation.tsx apps/web/src/features/admin/reconciliation apps/web/test/reconciliation-chart.test.ts apps/web/src/i18n apps/web/package.json pnpm-lock.yaml
git commit -m "feat(web): 新增对账报表页与差异分布图表"
```

---

### Task 11: 全量回归与沙箱端到端验收

**Files:**

- Modify: 无（验证任务；若验收发现问题，回到对应任务修复）

- [ ] **Step 1: 全量回归**

Run: `pnpm exec turbo run test typecheck build --force && pnpm lint && pnpm --filter @repo/server test:integration`
Expected: 所有任务成功、lint 0 错误、集成测试全通过；把各包用例数与耗时贴进验收记录

- [ ] **Step 2: 准备管理员与支付订单**

用 psql 把测试账号提权：`update users set role='ADMIN' where email='<admin 测试邮箱>'`；再通过前端买一笔 10 元点卡（若回调穿透不可用，等 +1~+3 分钟查单补偿转 PAID），记录订单号。

- [ ] **Step 3: 沙箱退款验收**

管理员在 `/admin/orders` 列表筛出该订单并点「退款」发起部分退款（例如 400 分）：核对 `refund_records` 一条 `SUCCESS`、`wallet_transactions` 有 `REFUND_DEDUCT -400`、订单变 `PARTIALLY_REFUNDED`、支付宝沙箱交易退款金额正确；再用相同 `idempotencyKey` 重放一次，确认不重复扣减；最后退满剩余额度，确认订单变 `REFUNDED`。

- [ ] **Step 4: 边界验收**

余额不足场景：把钱包余额消耗到低于应扣积分后申请退款，确认返回 `INSUFFICIENT_BALANCE` 且未调用渠道；超额场景：申请超过可退额度的金额，确认返回 `REFUND_EXCEEDS_REFUNDABLE`。

- [ ] **Step 5: 对账验收**

在管理后台触发对账（`source: MOCK`），用模拟账单构造三类差异各 1 条，确认 `reconciliation_runs` 计数、`reconciliation_discrepancies` 记录类型正确、报表页表格与图表展示一致；再次触发同一账单日期，确认 `billDate` 唯一约束不会破坏历史（同一天重复跑时删除该日旧 `discrepancies` 后再写入，或改为允许覆盖的 upsert，二者择一并写清理由）。

- [ ] **Step 6: 记录验收结果并提交修复（如有）**

把关键命令输出与断言结果写入本次验收记录；若发现缺陷，按「先写失败用例 → 修复 → 全绿」的 TDD 流程在对应任务范围内修复，并单独提交。

---

## 自检记录（写完计划后按 spec 逐条核对）

- **Spec 覆盖**：§3.4 退款表 → Task 2/3；§3.5 钱包 → Task 3；§3.6 账本 `REFUND_DEDUCT` → Task 3；§4.1 信封与错误码 → Task 1/5；§5 Phase 4 退款流程 → Task 3/4/5；对账三类异常与报表 → Task 6/7/10；每日自动化 → Task 8。无遗漏项。
- **超出 spec 的实现决策**：`refund_records.idempotency_key`（防重复退款）、`users.role` 角色字段（管理员界定）、`reconciliation_runs` / `reconciliation_discrepancies` 两张表（报表持久化）、订阅按未使用天数比例退款（用户确认的口径，spec 未定义）。
- **类型一致性**：`RefundResult` / `RefundableQuote` / `BillEntry` / `ReconciliationDiscrepancyType` 在 Task 1 定义，后续任务只消费不重定义；`planRefund` 的返回形状在 Task 3 内自洽。
- **Review Focus 对应测试**：第 1、2 条 → Task 5 集成用例；第 3 条 → Task 1 与 Task 3 用例；第 4 条 → Task 4 服务用例；第 5 条 → Task 1 与 Task 7 用例。
