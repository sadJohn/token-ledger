# TokenLedger Phase 5 用户订单中心与退款申请工单实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: 使用 executing-plans 逐任务实现本计划。步骤用 `- [ ]` 跟踪。

**Goal:** 交付用户侧「我的订单」页面与退款申请工单闭环：登录用户可分页查看自己的订单并按状态筛选；对 `PENDING` 订单可继续支付或取消，取消时复用「先查单、已支付则入账、未支付则关渠道再关本地单」的补偿链路，保证并发与重复操作下不丢已支付资金；对已支付订单可发起退款申请工单（含申请原因、期望金额，不直接触发渠道退款），管理员在后台审核通过后复用 Phase 4 退款链路执行退款，驳回需记录原因。

**Architecture:** 契约先行：`@repo/shared` 新增 `userOrderListQuerySchema`、`OrderCancelFailed` 与退款申请工单 DTO/状态/错误码，并给单号前缀增加 `RT`；`apps/server` 的 `OrdersRepository.listForUser` + `OrdersService.listOwnedOrders` + `GET /api/orders` 提供当前用户分页列表；取消逻辑放在 `PaymentsService.cancelPendingOrder`（复用 `AlipayService` 与 `PaymentsRepository`，抽出 `closeExpiredOrder` 的公共关单私有方法），由注册在 `PaymentsModule` 的 `OrdersCancelController` 暴露 `POST /api/orders/:orderNo/cancel`，避免 `OrdersModule` 与 `PaymentsModule` 循环依赖；继续支付直接复用现有 `POST /api/payments/alipay/page-pay`；`packages/db` 新增 `refund_tickets` 表与 `refund_ticket_status` 枚举（`PENDING → APPROVING → APPROVED / REJECTED`）；`apps/server` 新增 `RefundTicketsModule`（用户申请/查看、管理员列表/通过/驳回），审批通过调用现有 `RefundsService.refund` 并以持久化 `approvalKey` 派生幂等键防止重复退款；`apps/web` 新增 `/orders` 页面（订单表格、继续支付、取消确认、退款申请弹窗与我的退款申请列表）与 `/admin/refund-tickets` 管理页（筛选、通过金额确认、驳回原因）。

**Tech Stack:** NestJS 12.6.3（NodeAdapter）、Drizzle ORM 1.0.0-rc.6、alipay-sdk 4.14.0、bullmq 6.7.14、zod 4.6.7、big.js 7.0.1、React 19.3.1 + TanStack Router/Query/Table v9 + ky 2.3.0 + shadcn/ui + sonner。**不新增任何依赖。**

**Spec:** `PROJECT_SPEC.md`（§3.2 orders、§3.3 payment_records、§3.4 refund_records、§4 不变量、§5 Phase 5）。

## Global Constraints

- 只用 pnpm；本计划不安装新包，全部复用现有依赖。
- 所有金额是「分」整数（`BIGINT`）；展示换算只能用 `@repo/shared` 的 `centsToYuan`，禁止原生浮点运算。
- 加锁/状态流转沿用既有不变量：订单相关写操作不得绕过现有支付入账/关单仓储逻辑；关单前必须先向渠道查单，渠道已支付时必须走 `confirmPaid` 入账，绝不允许直接关闭已支付订单。
- 退款申请工单只能对 `PAID` / `PARTIALLY_REFUNDED` 的本人订单创建，用户侧接口绝不直接调用渠道退款；同一订单同一时间只允许存在一条 `PENDING` / `APPROVING` 工单（订单行锁内检查）。
- 审批通过只能由管理员触发，必须复用 `RefundsService.refund`（不得复制退款扣减/渠道逻辑）；幂等键格式 `rt:${ticketNo}:${approvalKey}`（长度必须 ≤64）；渠道退款失败时工单从 `APPROVING` 回退 `PENDING` 并透传错误，允许管理员重试或驳回；已通过/已驳回工单再次审批或驳回返回 `REFUND_TICKET_STATUS_INVALID`。
- 时间一律 UTC 存库；对外 DTO 时间字段为 ISO 字符串；前端时间展示沿用 `toLocaleString()` / `toLocaleDateString()`。
- 所有 HTTP 响应必须经全局信封（`code`/`messageKey`/`message`/`data`/`timestamp`）；唯一例外仍是 `/api/payments/alipay/notify` 纯文本。
- 业务错误必须 `throw new BusinessException(ErrorCode.X, MessageKey.X, params?, HttpStatus.Y)`；Service 禁止硬编码文案；新增 Key 必须同时改 `apps/server/src/common/i18n/messages.ts` 的 zh-CN 与 en-US，以及 `apps/web/src/i18n/locales/zh-CN.ts` / `en-US.ts`。
- 路由挂载在 `main.ts` 的全局前缀 `api` 下：控制器写 `orders`，实际路径为 `/api/orders`，禁止重复写 `api/`。
- shared / db / server 为 ESM，相对导入带 `.js`；`apps/web` 不带后缀。TypeScript `strict: true`、禁止 `any`；只用 Biome。
- 服务端单元测试用 vitest 直接 `new` 类 + 替身，不使用 `@nestjs/testing`；需要真实数据库的用例放 `apps/server/test/integration`，跑 `pnpm --filter @repo/server test:integration`。
- 管理端订单/退款接口与页面保持原行为；`admin` 相关代码只做 `OrderStatusBadge` 的复用抽取，并在 Task 11 增加退款申请管理页。
- 每个任务单独提交，Conventional Commits，scope 取包名（`shared` / `server` / `web`）。

## Review Focus

1. **订单归属隔离**：用户 A 调用 `GET /api/orders` 只能看到自己的订单；取消用户 B 的订单必须返回 `ORDER_NOT_FOUND`（404），不得泄露订单存在，也不得改变 B 的订单状态 → Task 2 单测 + Task 4 集成用例。
2. **取消与渠道已支付竞态**：用户点取消时渠道已支付（回调漏单 / 已付款未回调）必须转入入账并返回 `PAID` 订单，不得调用关单、不得把订单置为 `CLOSED`；重复取消返回 `ORDER_STATUS_INVALID` 且钱包只入账一次 → Task 3 单测 + Task 4 集成用例。
3. **关单失败不丢单**：渠道查单显示未支付、关单失败且补查仍未支付时，返回 `ORDER_CANCEL_FAILED`（502）且本地订单保持 `PENDING`，不能出现渠道未关单却本地已关单；补查发现已支付则入账 `PAID` → Task 3 单测。
4. **继续支付边界**：仅 `PENDING` 且未过期订单可继续支付，已过期返回 `ORDER_EXPIRED`，非 `PENDING` 返回 `ORDER_STATUS_INVALID`；多次发起支付不产生重复支付流水（现有 `ensureInitRecord` 幂等）→ Task 3 保持 `closeExpiredOrder` 原有单测通过 + Task 5 前端过期订单禁用支付按钮。
5. **列表与页面数据一致性**：取消成功或收银台关闭后订单列表必须失效刷新；用户订单分页筛选使用白名单 `status`，分页字段仍走 `paginationQuerySchema` 默认值与上限 → Task 1 schema 用例 + Task 5 页面行为。
6. **退款申请与归属/状态校验**：用户只能对本人 `PAID` / `PARTIALLY_REFUNDED` 订单申请退款，金额不得超过订单金额；对 `PENDING`/`CLOSED` 或他人订单必须拒绝；同一订单在 `PENDING`/`APPROVING` 期间重复申请必须返回 `REFUND_TICKET_ALREADY_PENDING`（409），不得落两条工单 → Task 8 单测 + Task 9 集成用例。
7. **审批通过不复用不安全的退款入口**：管理员通过与手动退款一样必须复用 `RefundsService.refund` 的额度校验、积分扣回、渠道退款与失败回滚；渠道已成功但工单仍 `APPROVING` 时重试必须靠同一 `approvalKey` 幂等键返回原退款结果并落 `APPROVED`，绝不二次渠道退款 → Task 8 单测 + Task 9 集成用例。
8. **驳回与状态机**：仅 `PENDING` 可驳回且必须记录驳回原因与审核管理员；`APPROVED`/`REJECTED` 工单终态不可再次审批或驳回；驳回不触发任何资金或渠道动作 → Task 8 单测 + Task 9 集成用例。
9. **工单查询权限与数据脱敏**：用户 `GET /api/refund-tickets` 只能看到自己的工单；管理员列表包含用户邮箱但用户侧接口不返回其他用户信息；管理端 `/admin/refund-tickets` 与审批/驳回接口全部 `AdminGuard` 保护 → Task 8 单测 + Task 9 集成用例 + Task 11 页面路由校验。

---

### Task 1: 共享契约（用户订单列表查询 schema 与取消订单错误码）

**Files:**

- Modify: `packages/shared/src/schemas/order.ts`
- Modify: `packages/shared/src/errors/error-codes.ts`
- Modify: `packages/shared/src/errors/message-keys.ts`
- Create: `packages/shared/test/order.test.ts`
- Modify: `apps/server/src/common/i18n/messages.ts`

**Interfaces:**

- Produces: `userOrderListQuerySchema` / `UserOrderListQuery`（`page`、`pageSize` 继承 `paginationQuerySchema`，`status?: OrderStatus`）
- Produces: `ErrorCode.OrderCancelFailed = 'ORDER_CANCEL_FAILED'`、`MessageKey.OrderCancelFailed = 'order.error.cancel_failed'`

- [ ] **Step 1: 写失败测试 `packages/shared/test/order.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import { userOrderListQuerySchema } from '../src/schemas/order.js'

describe('userOrderListQuerySchema', () => {
  it('空对象使用默认分页参数', () => {
    expect(userOrderListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 })
  })

  it('接受合法 status 与字符串化分页参数', () => {
    expect(
      userOrderListQuerySchema.parse({ page: '2', pageSize: '10', status: 'PENDING' }),
    ).toEqual({ page: 2, pageSize: 10, status: 'PENDING' })
  })

  it('拒绝非白名单 status', () => {
    expect(() => userOrderListQuerySchema.parse({ status: 'UNKNOWN' })).toThrow()
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter @repo/shared test order`
Expected: FAIL，报错 `userOrderListQuerySchema` 未导出（或 `Cannot find module` / import 为 undefined）。

- [ ] **Step 3: 实现 schema 与错误码**

`packages/shared/src/schemas/order.ts` 顶部新增 `import { paginationQuerySchema } from './pagination.js'`，并追加：

```ts
/** 当前登录用户的订单分页查询：status 为可选白名单状态过滤，排序固定按创建时间倒序。 */
export const userOrderListQuerySchema = paginationQuerySchema.extend({
  status: orderStatusSchema.optional(),
})
export type UserOrderListQuery = z.infer<typeof userOrderListQuerySchema>
```

`error-codes.ts` 新增 `OrderCancelFailed: 'ORDER_CANCEL_FAILED'`；`message-keys.ts` 新增 `OrderCancelFailed: 'order.error.cancel_failed'`；`apps/server/src/common/i18n/messages.ts` 同时补充：

- zh-CN：`'order.error.cancel_failed': '取消订单失败，请稍后重试'`
- en-US：`'order.error.cancel_failed': 'Failed to cancel the order; please try again later'`

`packages/shared/src/index.ts` 已导出 `schemas/order.js` 与 errors，无需改动。

- [ ] **Step 4: 跑测试与类型检查**

Run: `pnpm --filter @repo/shared test && pnpm --filter @repo/shared typecheck`
Expected: 全部 PASS，无类型错误。

- [ ] **Step 5: 提交**

```bash
git add packages/shared/src/schemas/order.ts packages/shared/src/errors/error-codes.ts packages/shared/src/errors/message-keys.ts packages/shared/test/order.test.ts apps/server/src/common/i18n/messages.ts
git commit -m "feat(shared): 新增用户订单列表查询契约与取消订单错误码"
```

---

### Task 2: 后端用户订单列表（仓储分页 + Service 映射 + `GET /api/orders`）

**Files:**

- Modify: `apps/server/src/modules/orders/orders.repository.ts`
- Modify: `apps/server/src/modules/orders/orders.service.ts`
- Modify: `apps/server/src/modules/orders/orders.controller.ts`
- Modify: `apps/server/test/orders.service.test.ts`

**Interfaces:**

- Produces: `OrdersRepository.listForUser(userId: string, query: UserOrderListQuery): Promise<Paginated<OrderWithProduct>>`
- Produces: `OrdersService.listOwnedOrders(userId: string, query: UserOrderListQuery): Promise<Paginated<OrderDto>>`
- Produces: `GET /api/orders?page=&pageSize=&status=`（`SessionGuard`，仅返回 `userId` 本人的订单）

- [ ] **Step 1: 写失败测试（扩展 `apps/server/test/orders.service.test.ts`）**

在 `fakeRepository()` 中补充 `listForUser = vi.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 20 }))`，新增 `describe('OrdersService.listOwnedOrders')`：

- 仓储返回两条 `OrderWithProduct` 时，`listOwnedOrders('u1', { page: 1, pageSize: 20, status: 'PENDING' })` 调用 `repository.listForUser('u1', query)`，并把每条映射为 `OrderDto`（`productNameKey` 来自商品联表、日期为 ISO 字符串、不暴露 `userId`/主键/`updatedAt`）。
- 空结果时返回 `{ items: [], total: 0, page: 1, pageSize: 20 }`。

Run: `pnpm --filter @repo/server test orders.service`
Expected: FAIL，`listOwnedOrders` 不存在 / 返回不符合预期。

- [ ] **Step 2: 实现仓储 `listForUser`**

在 `OrdersRepository` 新增方法（与 `listForAdmin` 同风格，但**必须**强制 `eq(orders.userId, userId)`）：

- `toOffsetPagination(query)` 得 `limit` / `offset`；
- `conditions = [eq(orders.userId, userId)]`，若 `query.status` 追加 `eq(orders.status, query.status)`；
- 先 `count(*)::int` 统计总数；再查 `select({ order: orders, productNameKey: products.nameKey }).from(orders).innerJoin(products, eq(orders.productId, products.id)).where(and(...conditions)).orderBy(desc(orders.createdAt)).limit(limit).offset(offset)`；
- 返回 `paginate(rows, Number(countRow?.total ?? 0), query)`（每项保持 `OrderWithProduct` 结构）。

- [ ] **Step 3: 实现 Service 与 Controller**

`OrdersService` 新增：

```ts
/** 当前用户订单分页列表：只按 userId 过滤，复用 toOrderDto 统一出网字段。 */
async listOwnedOrders(
  userId: string,
  query: UserOrderListQuery,
): Promise<Paginated<OrderDto>> {
  const page = await this.repository.listForUser(userId, query)
  return { ...page, items: page.items.map(toOrderDto) }
}
```

`OrdersController` 新增（注意放在 `@Get(':orderNo')` 之前）：

```ts
@Get()
async list(
  @CurrentUser() user: SessionUser,
  @Query(new ZodValidationPipe(userOrderListQuerySchema))
  query: UserOrderListQuery,
): Promise<Paginated<OrderDto>> {
  return this.ordersService.listOwnedOrders(user.id, query)
}
```

补充 import：`Query`、`userOrderListQuerySchema`、`type UserOrderListQuery`、`type Paginated`。

- [ ] **Step 4: 跑测试、类型检查与 lint**

Run: `pnpm --filter @repo/server test orders.service && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: 全部通过。

- [ ] **Step 5: 提交**

```bash
git add apps/server/src/modules/orders/orders.repository.ts apps/server/src/modules/orders/orders.service.ts apps/server/src/modules/orders/orders.controller.ts apps/server/test/orders.service.test.ts
git commit -m "feat(server): 新增当前用户订单分页列表接口"
```

---

### Task 3: 后端取消待支付订单（复用查单/关单补偿 + `POST /api/orders/:orderNo/cancel`）

**Files:**

- Modify: `apps/server/src/modules/payments/payments.service.ts`
- Create: `apps/server/src/modules/payments/orders-cancel.controller.ts`
- Modify: `apps/server/src/modules/payments/payments.module.ts`
- Modify: `apps/server/test/payments.confirm.service.test.ts`

**Interfaces:**

- Produces: `PaymentsService.cancelPendingOrder(userId: string, orderNo: string): Promise<OrderDto>`
- Produces: `POST /api/orders/:orderNo/cancel`（`SessionGuard`，返回取消后的 `OrderDto`：正常取消为 `CLOSED`，渠道已支付则同步入账为 `PAID`）

**实现要点（Why）：**

- `closeExpiredOrder` 目前把「查单 → 已支付入账 / 未支付关单 → 关单失败补查」都写在方法里；抽出 private `closeOrCreditPendingOrder(orderNo)`，`closeExpiredOrder` 只委托调用，保持超时任务与既有单测行为不变（失败仍抛 `PaymentInitFailed` 供 BullMQ 重试）。
- `cancelPendingOrder` 顺序：
  1. `ordersService.getOwnedOrder(userId, orderNo)`：不存在或非本人一律 `ORDER_NOT_FOUND`（404）；
  2. 状态非 `PENDING` 抛 `ORDER_STATUS_INVALID`（409），不调用渠道；
  3. 调用 `closeOrCreditPendingOrder(orderNo)`（允许已过期但仍是 `PENDING` 的订单取消；内部会再次判断状态，天然兼容与回调/超时任务的竞态）；
  4. 捕获 `BusinessException` 且 `code === ErrorCode.PaymentInitFailed` 时包装为 `OrderCancelFailed`（502，`MessageKey.OrderCancelFailed`，参数 `{ orderNo }`），其他异常透传；
  5. 返回 `ordersService.getOwnedOrderDto(userId, orderNo)` 获取最新状态（渠道已支付竞态时返回 `PAID`；正常取消返回 `CLOSED`）。
- 控制器放在 `PaymentsModule`（而非 `OrdersModule`）：取消依赖 `PaymentsService`/`AlipayService`/`PaymentsRepository`，而 `PaymentsModule` 已经 import `OrdersModule`；新控制器 `@Controller('orders')` + `@Post(':orderNo/cancel')`，避免引入 `forwardRef` 循环依赖，同时保持 REST 路径 `/api/orders/:orderNo/cancel`。
- 用户取消后已排队的 1/3/10 分钟查单与 15 分钟关单任务无需删除：`syncOrderWithChannel`/`closeExpiredOrder` 对非 `PENDING` 订单都会幂等短路。

- [ ] **Step 1: 写失败测试（扩展 `apps/server/test/payments.confirm.service.test.ts`）**

基于现有 `fakeRepo()` / 假 `OrdersService` / 假 `AlipayService` 替身，新增 `describe('PaymentsService.cancelPendingOrder')`：

1. **非本人或不存在**：`ordersService.getOwnedOrder` 抛 `OrderNotFound` → 原样透传，`alipay.queryTrade` / `closeTrade` 均未调用。
2. **非 PENDING**：订单状态为 `PAID` / `CLOSED` → 抛 `OrderStatusInvalid`（409），不调用渠道。
3. **正常取消**：`queryTrade` 返回 `WAIT_BUYER_PAY`，`closeTrade` 返回 `{ code: '10000' }` → `closePendingOrder` 被调用一次，返回值是 `getOwnedOrderDto` 给出的 `CLOSED` 订单。
4. **渠道已支付竞态**：`queryTrade` 返回 `TRADE_SUCCESS`（带 `tradeNo`/`totalAmount`）→ `applyPaidAndCredit` 被调用（`confirmPaid` 入账），`closeTrade` 与 `closePendingOrder` 均未调用，返回 `PAID` 订单。
5. **渠道无交易视为已关**：`closeTrade` 返回 `subCode: 'ACQ.TRADE_NOT_EXIST'` → 调用 `closePendingOrder`，返回 `CLOSED`。
6. **关单失败且补查未支付**：第一次 `queryTrade` 未支付、`closeTrade` 失败、第二次 `queryTrade` 仍未支付 → 抛 `OrderCancelFailed`（502，`MessageKey.OrderCancelFailed`），`closePendingOrder` 未调用。
7. **关单失败但补查已支付**：第一次查单未支付、`closeTrade` 失败、补查 `TRADE_SUCCESS` → 入账，`closePendingOrder` 未调用，返回 `PAID`。

Run: `pnpm --filter @repo/server test payments.confirm.service`
Expected: FAIL，`cancelPendingOrder` 不存在。

- [ ] **Step 2: 实现关单公共方法与取消接口**

1. 在 `PaymentsService` 中把 `closeExpiredOrder` 的主体逻辑原样抽成 `private async closeOrCreditPendingOrder(orderNo: string): Promise<void>`；`closeExpiredOrder` 改为委托调用，保持原错误码 `PaymentInitFailed` 与日志/重试语义。
2. 新增 `cancelPendingOrder(userId, orderNo)` 按上面的顺序实现；补 import `type OrderDto`、`Paginated` 不需要、`HttpStatus` 已有。
3. 新增 `apps/server/src/modules/payments/orders-cancel.controller.ts`：

```ts
import { Controller, Param, Post, UseGuards } from '@nestjs/common'
import type { OrderDto } from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorator.js'
import { SessionGuard } from '../../common/guards/session.guard.js'
import type { SessionUser } from '../auth/auth.service.js'
import { PaymentsService } from './payments.service.js'

/** 用户取消待支付订单：与支付发起/查单关单共享 PaymentsService 的渠道与幂等链路。 */
@Controller('orders')
@UseGuards(SessionGuard)
export class OrdersCancelController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post(':orderNo/cancel')
  async cancel(
    @CurrentUser() user: SessionUser,
    @Param('orderNo') orderNo: string,
  ): Promise<OrderDto> {
    return this.paymentsService.cancelPendingOrder(user.id, orderNo)
  }
}
```

4. `payments.module.ts` 的 `controllers` 追加 `OrdersCancelController`。

- [ ] **Step 3: 跑单测、类型检查与 lint**

Run: `pnpm --filter @repo/server test && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: 新增 7 个取消用例与原有 `closeExpiredOrder` 用例全部 PASS。

- [ ] **Step 4: 提交**

```bash
git add apps/server/src/modules/payments/payments.service.ts apps/server/src/modules/payments/orders-cancel.controller.ts apps/server/src/modules/payments/payments.module.ts apps/server/test/payments.confirm.service.test.ts
git commit -m "feat(server): 新增待支付订单取消接口与渠道关单复用"
```

---

### Task 4: 集成测试（列表隔离 + 取消成功 / 渠道已支付竞态 / 重复取消）

**Files:**

- Create: `apps/server/test/integration/order-cancel-flow.integration.test.ts`
- Modify（仅在需要时）: `apps/server/test/integration/fixtures.ts`

**测试场景（真实 Postgres + 真实 `OrdersService`/`OrdersRepository`/`PaymentsService`/`PaymentsRepository`，仅替身 `AlipayService` 渠道方法与 `ConfigService`/通知网关）：**

- [ ] **Step 1: 用例 1 —— 用户订单列表隔离与筛选**

种子用户 A 两个订单（`PENDING`、`PAID`）与用户 B 一个订单；断言 `listOwnedOrders(A, { page:1,pageSize:20 })` 只含 A 的两单且按创建时间倒序；带 `status: 'PENDING'` 只返回 A 的待支付单；分页 `pageSize: 1` 时 `total` 仍为 2、`items` 长度 1。

- [ ] **Step 2: 用例 2 —— 取消待支付订单**

种子用户 A 的 `PENDING` 订单与 `INIT` 支付流水；替身 `queryTrade` 返回 `WAIT_BUYER_PAY`、`closeTrade` 返回 `{ code: '10000' }`；`cancelPendingOrder(A, orderNo)` 后断言订单 `CLOSED`、支付流水 `CLOSED`、钱包无流水且未创建入账；随后用户 B 调用 `cancelPendingOrder(B, orderNo)` 得到 `OrderNotFound` 且订单仍为 `CLOSED`/无变化。另断言 `closeTrade` 因 `ACQ.TRADE_NOT_EXIST` 时同样能关闭本地 `PENDING` 订单。

- [ ] **Step 3: 用例 3 —— 渠道已支付竞态与重复取消**

种子用户 A 的 `PENDING` 订单，替身 `queryTrade` 返回 `TRADE_SUCCESS`（金额与订单一致、带 `tradeNo`）；第一次 `cancelPendingOrder` 返回 `PAID` 且钱包只增加一笔对应积分/订阅、`wallet_transactions` 恰好一条 `RECHARGE`、`closeTrade` 未调用、`payment_records` 更新为 `SUCCESS`；第二次 `cancelPendingOrder` 抛 `OrderStatusInvalid` 且钱包余额与流水数不变。

- [ ] **Step 4: 运行集成测试**

Run: `pnpm --filter @repo/server test:integration order-cancel-flow && pnpm --filter @repo/server test:integration`
Expected: 新增用例与既有 3 个集成文件全部 PASS（测试结束清理夹具数据，不污染本地开发库）。

- [ ] **Step 5: 提交**

```bash
git add apps/server/test/integration/order-cancel-flow.integration.test.ts apps/server/test/integration/fixtures.ts
git commit -m "test(server): 补充用户订单列表与取消订单集成测试"
```

> 若本步未改动 `fixtures.ts`，提交命令中删掉该文件路径。

---

### Task 5: 前端「我的订单」页面（列表、继续支付、取消订单与导航入口）

**Files:**

- Modify: `apps/web/src/features/orders/api.ts`
- Modify: `apps/web/src/features/orders/order-status.ts`
- Create: `apps/web/src/features/orders/order-status-badge.tsx`
- Modify: `apps/web/src/features/admin/orders/order-table.tsx`（改用共享 `OrderStatusBadge`，行为不变）
- Create: `apps/web/src/features/orders/user-order-table.tsx`
- Create: `apps/web/src/features/orders/cancel-order-dialog.tsx`
- Create: `apps/web/src/routes/_authenticated/orders.tsx`
- Modify: `apps/web/src/components/site-header.tsx`
- Modify: `apps/web/src/i18n/locales/zh-CN.ts`
- Modify: `apps/web/src/i18n/locales/en-US.ts`
- Modify: `apps/web/src/routeTree.gen.ts`（由 `pnpm --filter @repo/web build` 自动生成，禁止手写）
- Create: `apps/web/test/orders-api.test.ts`
- Modify: `apps/web/test/order-status.test.ts`

**Interfaces:**

- Produces（`features/orders/api.ts`）：
  - `userOrdersQueryKey = ['orders'] as const`
  - `userOrdersListQueryKey(query: UserOrderListQuery)` → `['orders', 'list', query]`
  - `getOrdersApi(query: UserOrderListQuery): Promise<Paginated<OrderDto>>`
  - `cancelOrderApi(orderNo: string): Promise<OrderDto>` → `POST orders/${encodeURIComponent(orderNo)}/cancel`
  - 保留现有 `orderQueryKey`、`postOrdersApi`、`getOrderApi` 不变（详情 key `['orders', orderNo]` 与列表 `'list'` 段不冲突）
- Produces（`features/orders/order-status.ts`）：`isExpiredOrder(expiredAt: string, now?: number): boolean`
- Produces：`/orders` 路由（`_authenticated` 下，未登录自动跳登录）

- [ ] **Step 1: 写失败测试**

1. `apps/web/test/order-status.test.ts` 增加 `isExpiredOrder` 用例：`expiredAt` 早于 `now` 返回 `true`、晚于 `now` 返回 `false`（传入固定 `now` 保证稳定）。
2. `apps/web/test/orders-api.test.ts`：通过 `vi.mock('@/lib/api-client')`（或直接 mock `apiGet`/`apiPost`）验证 `getOrdersApi({page:2,pageSize:20,status:'PENDING'})` 请求 `orders?page=2&pageSize=20&status=PENDING`，无 status 时不带该参数；`cancelOrderApi('TL...')` 以 `orders/TL.../cancel` 调用 `apiPost`。

Run: `pnpm --filter @repo/web test order-status orders-api`
Expected: FAIL。

- [ ] **Step 2: 实现 API、状态工具与共享状态 Badge**

1. `features/orders/api.ts` 按 Interfaces 补充；列表请求使用 `URLSearchParams({ page: String(query.page), pageSize: String(query.pageSize) })`，有 `status` 时追加 `params.set('status', query.status)`。
2. `order-status.ts` 新增：

```ts
/** 订单是否已过期：过期但仍为 PENDING 的订单不可继续支付（可由用户取消或等超时任务关单）。 */
export function isExpiredOrder(expiredAt: string, now: number = Date.now()): boolean {
  return new Date(expiredAt).getTime() <= now
}
```

3. 把管理端订单表格里的状态颜色映射提取为 `features/orders/order-status-badge.tsx`：接收 `status: OrderStatus`，使用现有 6 状态色系 `Badge variant="outline"` 渲染 `t(orderStatusMessageKey(status))`；管理端 `order-table.tsx` 与用户端表格共同使用，删除管理端本地重复映射。

- [ ] **Step 3: 实现用户订单表格与取消弹窗**

1. `user-order-table.tsx`：TanStack Table v9（`tableFeatures({})` + `createColumnHelper` + `useTable`） + shadcn `Table`；列：订单号（`font-mono text-xs`）、商品（`t(productNameKey)`）、金额（`¥${centsToYuan(amountCents)}`）、状态（`<OrderStatusBadge />`）、创建时间、过期时间（`toLocaleString()` / `—`）、操作。空数据行显示 `t('orders.empty')`（跨 7 列 `colSpan={7}`）。
2. 操作列：仅 `status === 'PENDING'` 渲染两个按钮：
   - 「去支付」：当 `isExpiredOrder(order.expiredAt)` 时禁用；`payingOrderNo === orderNo` 时禁用并显示加载图标；回调 `onPay(order)`。
   - 「取消订单」：回调 `onCancel(orderNo)`。
3. `cancel-order-dialog.tsx`：props `orderNo: string | null`、`open`、`onOpenChange`；使用 `useMutation<OrderDto, Error, string>` 调用 `cancelOrderApi`；确认按钮提交中禁用并显示 `orders.cancelling`；成功后 `queryClient.invalidateQueries({ queryKey: userOrdersQueryKey })`，按返回状态 toast：`status === 'CLOSED'` → `t('orders.cancel_success')`，`status === 'PAID'` → `t('orders.cancel_paid')`，随后关闭弹窗；失败 `toast.error(error.message)`。使用 shadcn `Dialog`（含 `DialogFooter`），取消按钮关闭弹窗。

- [ ] **Step 4: 实现 `/orders` 页面、继续支付与导航**

1. 新建 `apps/web/src/routes/_authenticated/orders.tsx`：
   - `page`、`status: OrderStatus | ''`、`selectedCancelOrderNo`、`payingOrderNo`、`checkout: { order: OrderDto; payUrl: string } | null` 状态；
   - `useQuery({ queryKey: userOrdersListQueryKey(query), queryFn: () => getOrdersApi(query), placeholderData: keepPreviousData })`，`query` 含 `page`、`pageSize: 20`、可选 `status`；`error` 变化时 `toast.error`；
   - 状态筛选 `<select>` 遍历 `orderStatusSchema.options`（含“全部状态”），切换时 `setPage(1)`；复用 `TablePagination` 分页；
   - `handlePay(order)`：置 `payingOrderNo`，调 `postPagePayApi(order.orderNo)`，成功后 `window.open(payUrl, '_blank', 'noopener')` 并 `setCheckout({ order, payUrl })`；失败 `toast.error`（如 `ORDER_EXPIRED` / `ORDER_STATUS_INVALID`）并 `void ordersQuery.refetch()`；最后清空 `payingOrderNo`；
   - 复用现有 `<CashierDialog order={checkout.order} payUrl={checkout.payUrl} open onOpenChange={...} />`；弹窗关闭时清空 checkout 并 `void ordersQuery.refetch()`（支付成功由 `usePaymentSuccess` 自动 toast + 关闭，从而触发刷新）；
   - 取消弹窗挂载 `<CancelOrderDialog key={selectedCancelOrderNo ?? 'closed'} orderNo={selectedCancelOrderNo} open={selectedCancelOrderNo !== null} onOpenChange={...} />`（沿用 Task 9 的 key 重置模式）。
2. `site-header.tsx` 登录态导航增加 `<Link to="/orders">`（放在「钱包」前），文案 `t('nav.orders')`。
3. i18n（zh-CN / en-US 同步；`nav.orders` 中文「我的订单」/ 英文 `My Orders`），`orders` 命名空间：

```ts
orders: {
  title: '我的订单',
  empty: '暂无订单',
  order_no: '订单号',
  product: '商品',
  amount: '金额',
  status: '状态',
  created_at: '创建时间',
  expired_at: '过期时间',
  actions: '操作',
  pay: '去支付',
  cancel: '取消订单',
  cancel_title: '取消订单',
  cancel_desc: '确认取消订单 {{orderNo}} 吗？取消后不可恢复。',
  cancel_confirm: '确认取消',
  cancel_keep: '暂不取消',
  cancelling: '取消中…',
  cancel_success: '订单已取消',
  cancel_paid: '订单已支付，状态已更新',
}
```

- [ ] **Step 5: 运行测试与构建**

Run: `pnpm --filter @repo/web test && pnpm --filter @repo/web typecheck && pnpm --filter @repo/web lint && pnpm --filter @repo/web build`
Expected: 测试全过（新增 `orders-api` 与 `isExpiredOrder` 用例）、typecheck/lint 无错误、build 成功并自动更新 `routeTree.gen.ts`。

- [ ] **Step 6: 提交**

```bash
git add apps/web/src/features/orders apps/web/src/features/admin/orders/order-table.tsx apps/web/src/routes/_authenticated/orders.tsx apps/web/src/routeTree.gen.ts apps/web/src/components/site-header.tsx apps/web/src/i18n/locales/zh-CN.ts apps/web/src/i18n/locales/en-US.ts apps/web/test/orders-api.test.ts apps/web/test/order-status.test.ts
git commit -m "feat(web): 新增我的订单页、继续支付与取消订单"
```

---

### Task 6: 共享契约扩展（退款申请工单 DTO、状态、错误码与 RT 单号前缀）

**Files:**

- Create: `packages/shared/src/schemas/refund-ticket.ts`
- Modify: `packages/shared/src/index.ts`
- Modify: `packages/shared/src/errors/error-codes.ts`
- Modify: `packages/shared/src/errors/message-keys.ts`
- Modify: `packages/shared/src/utils/order-no.ts`
- Create: `packages/shared/test/refund-ticket.test.ts`
- Modify: `packages/shared/test/order-no.test.ts`
- Modify: `apps/server/src/common/i18n/messages.ts`

**Interfaces:**

- Produces（`refund-ticket.ts`）：
  - `refundTicketStatusSchema` / `RefundTicketStatus`：`'PENDING' | 'APPROVING' | 'APPROVED' | 'REJECTED'`
  - `createRefundTicketSchema` / `CreateRefundTicketInput`：`{ orderNo, expectedAmountCents: positive int, reason: trim 1..200 }`
  - `approveRefundTicketSchema` / `ApproveRefundTicketInput`：`{ refundAmountCents: positive int }`
  - `rejectRefundTicketSchema` / `RejectRefundTicketInput`：`{ reason: trim 1..200 }`
  - `refundTicketSchema` / `RefundTicketDto`：`{ ticketNo, orderNo, expectedAmountCents, reason, status, rejectReason: string|null, refundNo: string|null, createdAt, reviewedAt: string|null }`
  - `adminRefundTicketListItemSchema` / `AdminRefundTicketListItem`：`refundTicketSchema.extend({ userEmail: z.string() })`
  - `refundTicketListQuerySchema` / `RefundTicketListQuery`：`paginationQuerySchema.extend({ status?: refundTicketStatus, orderNo?: string })`
- Produces：`ErrorCode.RefundTicketNotFound = 'REFUND_TICKET_NOT_FOUND'`、`RefundTicketAlreadyPending = 'REFUND_TICKET_ALREADY_PENDING'`、`RefundTicketStatusInvalid = 'REFUND_TICKET_STATUS_INVALID'` 及对应 `MessageKey`：`refund_ticket.error.not_found`、`refund_ticket.error.already_pending`、`refund_ticket.error.status_invalid`
- Produces：`OrderNoPrefix` 扩展为 `'TL' | 'RF' | 'RT'`

- [ ] **Step 1: 写失败测试**

1. `packages/shared/test/refund-ticket.test.ts`：
   - `createRefundTicketSchema.parse({ orderNo: 'TL1', expectedAmountCents: 400, reason: '  不想用了  ' })` 的 `reason` 被 trim 为 `不想用了`；`expectedAmountCents` 为 0/小数/负数时抛错；`reason` 为空或超过 200 字抛错。
   - `approveRefundTicketSchema` 拒绝 0/小数金额；`rejectRefundTicketSchema` 要求非空原因。
   - `refundTicketListQuerySchema.parse({})` 返回默认分页；拒绝非白名单 `status`。
2. `packages/shared/test/order-no.test.ts` 增加：`buildOrderNo('RT', new Date(2026, 11, 17, 10, 0, 0), 7)` 返回 `RT20261217100000000007`。

Run: `pnpm --filter @repo/shared test refund-ticket order-no`
Expected: FAIL。

- [ ] **Step 2: 实现 schema、错误码与文案**

按 Interfaces 创建 `refund-ticket.ts`（复用 `paginationQuerySchema`，导入路径带 `.js`）并从 `packages/shared/src/index.ts` 导出；`order-no.ts` 的 `OrderNoPrefix` 增加 `'RT'`；错误码与 MessageKey 按 Interfaces 追加。`apps/server/src/common/i18n/messages.ts` 同时补充：

- zh-CN：`'refund_ticket.error.not_found': '退款申请不存在'`、`'refund_ticket.error.already_pending': '该订单已有待处理的退款申请'`、`'refund_ticket.error.status_invalid': '当前退款申请状态不允许该操作'`
- en-US：对应 `Refund request not found` / `This order already has a pending refund request` / `The current refund request status does not allow this operation`

- [ ] **Step 3: 跑测试与类型检查**

Run: `pnpm --filter @repo/shared test && pnpm --filter @repo/shared typecheck`
Expected: 全部 PASS。

- [ ] **Step 4: 提交**

```bash
git add packages/shared/src/schemas/refund-ticket.ts packages/shared/src/index.ts packages/shared/src/errors/error-codes.ts packages/shared/src/errors/message-keys.ts packages/shared/src/utils/order-no.ts packages/shared/test/refund-ticket.test.ts packages/shared/test/order-no.test.ts apps/server/src/common/i18n/messages.ts
git commit -m "feat(shared): 新增退款申请工单契约、错误码与 RT 单号前缀"
```

---

### Task 7: 数据模型（refund_tickets 表与退款申请状态枚举）

**Files:**

- Modify: `packages/db/src/schema/enums.ts`
- Create: `packages/db/src/schema/refund-tickets.ts`
- Modify: `packages/db/src/schema/index.ts`
- Create: `packages/db/drizzle/<生成时间>_phase5_refund_tickets.sql`（由 `db:generate` 生成，禁止手写）

**Interfaces:**

- Produces：`refundTicketStatusEnum = pgEnum('refund_ticket_status', ['PENDING','APPROVING','APPROVED','REJECTED'])`
- Produces：`refundTickets` 表（`id`、`ticketNo`、`userId`、`orderNo`、`expectedAmountCents`、`reason`、`status`、`approvalKey`、`rejectReason`、`refundNo`、`reviewedBy`、`reviewedAt`、`createdAt`、`updatedAt`）

- [ ] **Step 1: 修改 schema**

`enums.ts` 增加 `refundTicketStatusEnum` 并写中文注释「退款申请工单状态：待处理 / 退款处理中 / 已通过 / 已驳回」。

新增 `refund-tickets.ts`（延续项目约定：所有字段写中文注释、时间 `withTimezone: true`、不写 Drizzle relations）：

- `id: uuid('id').primaryKey()`（uuidv7 应用层生成）
- `ticketNo: text('ticket_no').notNull().unique()`（`RT + 时间戳 + 日序列`）
- `userId: text('user_id').notNull().references(() => users.id)`（申请人）
- `orderNo: text('order_no').notNull().references(() => orders.orderNo)`（关联订单号）
- `expectedAmountCents: bigint('expected_amount_cents', { mode: 'number' }).notNull()`（用户期望退款金额，单位分）
- `reason: text('reason').notNull()`（申请原因）
- `status: refundTicketStatusEnum('status').notNull().default('PENDING')`
- `approvalKey: text('approval_key')`（审批幂等键片段：进入 `APPROVING` 时生成 uuidv7，重试/崩溃恢复复用同一 `rt:${ticketNo}:${approvalKey}` 幂等键）
- `rejectReason: text('reject_reason')`（驳回原因）
- `refundNo: text('refund_no').references(() => refundRecords.refundNo)`（通过后关联的退款单号，可空）
- `reviewedBy: text('reviewed_by').references(() => users.id)`（审核管理员 ID，可空）
- `reviewedAt: timestamp('reviewed_at', { withTimezone: true })`（审核时间）
- `createdAt` / `updatedAt` 与现有表一致（`defaultNow()`，`$onUpdate(() => new Date())`）
- 索引：`index('refund_tickets_user_idx').on(table.userId, table.createdAt)`、`index('refund_tickets_order_idx').on(table.orderNo)`、`index('refund_tickets_status_idx').on(table.status)`

`schema/index.ts` 追加导出 `refund-tickets.js`。

- [ ] **Step 2: 生成迁移并检查**

Run: `pnpm --filter @repo/db db:generate && pnpm --filter @repo/db typecheck && pnpm --filter @repo/db lint`
Expected: 生成新的 SQL 迁移（仅包含枚举与 `refund_tickets` 表/索引），无多余改动。检查生成 SQL 中 `withTimezone`、外键与索引正确，再执行 `pnpm --filter @repo/db db:migrate` 验证本地库可迁移成功。

- [ ] **Step 3: 提交**

```bash
git add packages/db/src/schema/enums.ts packages/db/src/schema/refund-tickets.ts packages/db/src/schema/index.ts packages/db/drizzle
git commit -m "feat(db): 新增退款申请工单表与状态枚举"
```

---

### Task 8: 服务端退款申请工单（用户申请/查询 + 管理员列表/审批/驳回）

**Files:**

- Create: `apps/server/src/modules/refund-tickets/refund-tickets.repository.ts`
- Create: `apps/server/src/modules/refund-tickets/refund-tickets.service.ts`
- Create: `apps/server/src/modules/refund-tickets/refund-tickets.controller.ts`
- Create: `apps/server/src/modules/refund-tickets/refund-tickets.module.ts`
- Modify: `apps/server/src/app.module.ts`
- Create: `apps/server/test/refund-tickets.service.test.ts`

**Interfaces:**

- Produces：
  - `POST /api/refund-tickets`（`SessionGuard`）创建退款申请 → `RefundTicketDto`
  - `GET /api/refund-tickets?page=&pageSize=`（`SessionGuard`）当前用户工单分页 → `Paginated<RefundTicketDto>`
  - `GET /api/admin/refund-tickets?page=&pageSize=&status=&orderNo=`（`AdminGuard`）全部工单分页 → `Paginated<AdminRefundTicketListItem>`
  - `POST /api/admin/refund-tickets/:id/approve`（`AdminGuard`，body `ApproveRefundTicketInput`）→ `RefundTicketDto`
  - `POST /api/admin/refund-tickets/:id/reject`（`AdminGuard`，body `RejectRefundTicketInput`）→ `RefundTicketDto`
- Produces: `RefundTicketsRepository` 方法：`createTicket`、`listByUser`、`listForAdmin`、`findById`、`beginApproval`、`markApproved`、`revertApproval`、`reject`
- Produces: `RefundTicketsService` 方法：`create`、`listOwned`、`listForAdmin`、`approve`、`reject`

**实现要点（Why）：**

- **创建归属与并发校验在订单行锁内完成**（`createTicket` 单事务）：`SELECT * FROM orders WHERE order_no = ? FOR UPDATE`；订单不存在或 `userId` 不匹配 → `ORDER_NOT_FOUND`（404）；状态非 `PAID`/`PARTIALLY_REFUNDED` → `ORDER_STATUS_INVALID`（409）；`expectedAmountCents > order.amountCents` → `REFUND_AMOUNT_INVALID`（400）；查同订单 `status in ('PENDING','APPROVING')` 的工单存在则抛 `REFUND_TICKET_ALREADY_PENDING`（409）；全部通过后插入 `PENDING` 工单。锁订单行可串行化同一订单的并发申请，避免落两条待处理工单。
- **审批幂等状态机**：
  1. `findById(id)` 不存在 → `REFUND_TICKET_NOT_FOUND`（404）。
  2. 获取 Redis 锁 `lock:refund-ticket:${id}`（`ttlMs: 30_000`、`attempts: 1`）；抢不到抛 `REFUND_TICKET_STATUS_INVALID`（409），避免并发审批/驳回。
  3. `beginApproval(id)` 在事务内对工单行 `FOR UPDATE`：`PENDING` → 置 `APPROVING` 并生成 `approvalKey = uuidv7()`；`APPROVING` → 复用已有 `approvalKey`（支持上次审批成功后未来得及落终态的重试恢复）；`APPROVED`/`REJECTED` → 抛 `REFUND_TICKET_STATUS_INVALID`（409）。
  4. 固定幂等键 `rt:${ticketNo}:${approvalKey}`（长度 `3+22+1+36 = 62 ≤ 64`），调用 `RefundsService.refund({ orderNo, refundAmountCents: input.refundAmountCents, reason: ticket.reason, idempotencyKey })`。**禁止自行扣积分或调渠道退款。**
  5. `result.status === 'SUCCESS'` → `markApproved(id, { adminId, refundNo: result.refundNo })`（置 `APPROVED`、写 `refundNo`、`reviewedBy`、`reviewedAt`），返回 DTO。
  6. `RefundsService.refund` 抛异常（额度不足、积分不足、渠道失败等）→ `revertApproval(id)` 将 `APPROVING` 回退为 `PENDING` 并清空 `approvalKey`，原样重抛错误，管理员可调整金额重试或驳回。
  7. 返回值非 `SUCCESS`：`FAILED` 时同样回退 `PENDING` 并抛 `REFUND_CHANNEL_FAILED`（502）；`PROCESSING` 时保留 `APPROVING` 并抛 `REFUND_STATUS_INVALID`（409），同样依赖同一幂等键重试恢复。
  8. `finally` 释放 Redis 锁。
- **驳回**：`reject(id, adminId, { reason })` 在事务内锁工单行，仅 `PENDING` 允许置 `REJECTED` 并写 `rejectReason`、`reviewedBy`、`reviewedAt`；其他状态抛 `REFUND_TICKET_STATUS_INVALID`（409）。驳回不调用任何退款/渠道逻辑。
- **用户列表**按 `userId` 强制过滤、创建时间倒序分页；**管理端列表**联表 `users` 取 `userEmail`，支持 `status` 白名单与 `orderNo` 精确过滤。
- 控制器拆分：`UserRefundTicketsController`（`@Controller('refund-tickets')` + `SessionGuard`）与 `AdminRefundTicketsController`（`@Controller('admin/refund-tickets')` + `AdminGuard`，审批/驳回通过 `@CurrentUser() admin` 取管理员 ID 写入 `reviewedBy`）。模块 `RefundTicketsModule` imports `[RefundsModule, OrderNoModule]`，并加入 `AppModule.imports`。

- [ ] **Step 1: 写失败测试 `apps/server/test/refund-tickets.service.test.ts`**

用 vitest 直接 `new RefundTicketsService(fakeRepo, fakeRefundsService, fakeOrderNo, fakeLock)`，覆盖：

1. `create`：`orderNoService.next('RT')` 返回 `RT...`，调用 `repository.createTicket` 并返回 DTO；`OrderNoUnavailable` 异常透传。
2. `listOwned`：按 `userId` 与分页参数委托仓储，并将行映射为 ISO 时间 DTO。
3. `approve` 成功：`beginApproval` 返回 `APPROVING` + `approvalKey`，断言 `refundsService.refund` 入参 `{ orderNo, refundAmountCents, reason, idempotencyKey: 'rt:<ticketNo>:<approvalKey>' }` 且 key 长度 ≤64；随后 `markApproved` 被调用并返回 `APPROVED` DTO；`release` 被调用。
4. `approve` 工单不存在：抛 `RefundTicketNotFound`（404），不取锁。
5. `approve` 抢锁失败：抛 `RefundTicketStatusInvalid`（409），不调用 `beginApproval` / `refund`。
6. `approve` 退款抛 `RefundChannelFailed`：调用 `revertApproval` 后原样重抛，返回体不落 `APPROVED`。
7. `approve` 退款返回 `FAILED`：`revertApproval` + 抛 `RefundChannelFailed`（502）。
8. `approve` 退款返回 `PROCESSING`：不调用 `revertApproval`/`markApproved`，抛 `RefundStatusInvalid`（409）。
9. `approve` 恢复场景：`beginApproval` 返回已存在的 `APPROVING` + 原 `approvalKey`，断言幂等键与首次一致。
10. `reject`：委托仓储并返回 `REJECTED` DTO；仓储抛 `RefundTicketStatusInvalid` 时透传。

Run: `pnpm --filter @repo/server test refund-tickets.service`
Expected: FAIL。

- [ ] **Step 2: 实现仓储、服务、控制器与模块**

按 Interfaces 与实现要点创建四个文件并注册 `AppModule`。仓储列表与聚合字段在 SQL 侧完成；DTO 转换统一在 service 中处理（时间 `toISOString()`）；`getOwned` 等错误全部走 `BusinessException`。

- [ ] **Step 3: 跑单测、类型检查与 lint**

Run: `pnpm --filter @repo/server test && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: 新增用例与既有用例全部 PASS。

- [ ] **Step 4: 提交**

```bash
git add apps/server/src/modules/refund-tickets apps/server/src/app.module.ts apps/server/test/refund-tickets.service.test.ts
git commit -m "feat(server): 新增退款申请工单接口与审批复用退款链路"
```

---

### Task 9: 退款申请工单集成测试（申请校验、审批复用退款、驳回与归属隔离）

**Files:**

- Create: `apps/server/test/integration/refund-ticket-flow.integration.test.ts`
- Modify: `apps/server/test/integration/fixtures.ts`（清理顺序与必要夹具助手；`refund_tickets` 引用 `orders`/`users`/`refund_records`，必须在它们之前删除）

**测试场景（真实 Postgres + 真实 `RefundTicketsService`/`RefundTicketsRepository`/`RefundsService`/`RefundsRepository`，仅替身 `AlipayService` 渠道方法与通知网关）：**

- [ ] **Step 1: 用例 1 —— 申请校验与归属隔离**

种子用户 A 的 `PAID` 订单、用户 B 的 `PAID` 订单与用户 A 的 `PENDING` 订单；断言：

- A 对本人 `PAID` 订单提交期望金额 + 原因 → 生成 `PENDING` 工单，`ticketNo` 以 `RT` 开头；
- A 再次申请同一订单 → 抛 `RefundTicketAlreadyPending`（409），工单表仍只有一条；
- B 对 A 的订单申请 → 抛 `OrderNotFound`（404）；
- A 对 `PENDING` 订单申请 → 抛 `OrderStatusInvalid`（409）；
- 期望金额大于订单金额 → 抛 `RefundAmountInvalid`（400）；
- `listOwned(A, ...)` 只返回 A 自己的工单。

- [ ] **Step 2: 用例 2 —— 管理员审批通过复用退款链路**

种子用户 A 的 `PAID` 点卡订单（含对应积分钱包余额）与一条 `PENDING` 工单；替身 `AlipayService.refundTrade` 返回 `code: '10000'`；管理员调用 `approve(ticket.id, adminId, { refundAmountCents })` 后断言：

- 工单变 `APPROVED`，写入 `refundNo`、`reviewedBy = adminId`、`reviewedAt` 非空；
- `refund_records` 新增一条 `SUCCESS` 记录且 `refundNo` 与工单一致，订单状态按累计退款额变为 `REFUNDED`/`PARTIALLY_REFUNDED`；
- 钱包按 Phase 4 规则扣回积分并新增 `REFUND_DEDUCT` 流水；
- 再次 `approve` 或 `reject` 同一工单 → 抛 `RefundTicketStatusInvalid`（409），不产生第二笔退款；
- 同时断言 `listForAdmin({ status: 'APPROVED', orderNo })` 返回该工单且包含 `userEmail`。

- [ ] **Step 3: 用例 3 —— 驳回与失败回退**

- 新建一条 `PENDING` 工单，管理员 `reject(ticket.id, adminId, { reason })` → 工单 `REJECTED`、`rejectReason` 正确、`reviewedBy`/`reviewedAt` 写入；无任何 `refund_records` 变化；再次 `reject` 抛 `RefundTicketStatusInvalid`（409）。
- 新建另一条 `PENDING` 工单，替身渠道退款全部失败且 `queryRefund` 返回非成功：`approve` 抛 `RefundChannelFailed`（502），工单回退为 `PENDING`、`approvalKey` 清空、`refund_records` 为 `FAILED` 且钱包已回滚；随后将渠道替身改为成功并重新 `approve` → 生成新幂等键并成功置 `APPROVED`（验证失败后可重试）。

- [ ] **Step 4: 运行集成测试**

Run: `pnpm --filter @repo/server test:integration refund-ticket-flow && pnpm --filter @repo/server test:integration`
Expected: 新增用例与既有集成文件全部 PASS；夹具清理后本地库无残留测试数据。

- [ ] **Step 5: 提交**

```bash
git add apps/server/test/integration/refund-ticket-flow.integration.test.ts apps/server/test/integration/fixtures.ts
git commit -m "test(server): 补充退款申请工单申请审批驳回集成测试"
```

---

### Task 10: 前端用户侧退款申请（订单页申请弹窗与我的退款申请列表）

**Files:**

- Modify: `apps/web/src/features/orders/api.ts`
- Modify: `apps/web/src/features/orders/order-status.ts`
- Modify: `apps/web/src/features/orders/user-order-table.tsx`
- Create: `apps/web/src/features/orders/refund-apply-dialog.tsx`
- Create: `apps/web/src/features/orders/refund-ticket-table.tsx`
- Modify: `apps/web/src/routes/_authenticated/orders.tsx`
- Modify: `apps/web/src/i18n/locales/zh-CN.ts`
- Modify: `apps/web/src/i18n/locales/en-US.ts`
- Modify: `apps/web/test/orders-api.test.ts`
- Modify: `apps/web/test/order-status.test.ts`

**Interfaces:**

- Produces（`features/orders/api.ts`）：
  - `refundTicketsQueryKey = ['refund-tickets'] as const`
  - `userRefundTicketsListQueryKey(query: PaginationQuery)` → `['refund-tickets', 'list', query]`
  - `getMyRefundTicketsApi(query: PaginationQuery): Promise<Paginated<RefundTicketDto>>` → `GET refund-tickets?page=&pageSize=`
  - `createRefundTicketApi(input: CreateRefundTicketInput): Promise<RefundTicketDto>` → `POST refund-tickets`
- Produces（`features/orders/order-status.ts`）：`canApplyRefund(status: OrderStatus): boolean`（仅 `PAID` / `PARTIALLY_REFUNDED` 返回 true）

- [ ] **Step 1: 写失败测试**

1. `apps/web/test/order-status.test.ts` 增加 `canApplyRefund`：`PAID`、`PARTIALLY_REFUNDED` 为 true，其余状态为 false。
2. `apps/web/test/orders-api.test.ts` 增加：`getMyRefundTicketsApi({ page: 1, pageSize: 20 })` 请求 `refund-tickets?page=1&pageSize=20`；`createRefundTicketApi(input)` 向 `refund-tickets` POST 相同 body。

Run: `pnpm --filter @repo/web test order-status orders-api`
Expected: FAIL。

- [ ] **Step 2: 实现 API、可申请判断与申请弹窗**

- `api.ts` 按 Interfaces 补充；`order-status.ts` 增加 `canApplyRefund`。
- `refund-apply-dialog.tsx`：props 接收 `order: OrderDto | null`、`open`、`onOpenChange`；使用 `useMutation<RefundTicketDto, Error, CreateRefundTicketInput>`；表单字段「期望退款金额（元）」默认预填 `centsToYuan(order.amountCents)` 与「申请原因」textarea；提交时用 `yuanToCents` + `createRefundTicketSchema.safeParse({ orderNo: order.orderNo, expectedAmountCents, reason })` 校验，字段错误用中文/英文 i18n 文案展示；成功后 toast `orders.refund.success`、`queryClient.invalidateQueries({ queryKey: refundTicketsQueryKey })` 并关闭弹窗；失败 `toast.error(error.message)`（例如已有待处理申请时展示后端 message）。`order` 为空时返回 null；页面按 `key={selectedRefundOrderNo ?? 'closed'}` 挂载以便切换订单重置表单。

- [ ] **Step 3: 接入订单表格与我的退款申请列表**

- `user-order-table.tsx`：操作列在 `status === 'PENDING'` 的基础上，为 `canApplyRefund(order.status)` 的订单渲染「申请退款」按钮，回调 `onApplyRefund(order)`（`user-order-table.tsx` props 增加该回调）。
- 新建 `refund-ticket-table.tsx`：TanStack Table v9 + shadcn `Table`，列为工单号、订单号、期望金额（`¥` + `centsToYuan`）、状态（状态色：`PENDING` 黄、`APPROVING` 蓝、`APPROVED` 绿、`REJECTED` 红）、申请原因、驳回原因（无则 `—`）、申请时间；空数据跨列显示 `refundTickets.empty`。
- `routes/_authenticated/orders.tsx`：增加 `selectedRefundOrder` 状态与 `refundTicketPage` 状态；新增 `refundTicketsQuery` 查询当前用户工单；订单区块下方增加「我的退款申请」区块（标题 + `RefundTicketTable` + `TablePagination`），挂载 `RefundApplyDialog key={selectedRefundOrder?.orderNo ?? 'closed'}`；创建成功后工单列表刷新；点击申请按钮设置 `setSelectedRefundOrder(order)`。

- [ ] **Step 4: 补充 i18n**

zh-CN / en-US 同步新增：

- `orders.apply_refund`: 申请退款 / `Request Refund`
- `orders.refund` 命名空间：`dialog_title` 申请退款、`amount_yuan` 期望退款金额（元）、`reason` 申请原因、`reason_placeholder`、`submit` 提交申请、`submitting` 提交中…、`success` 退款申请已提交、`errors.amount` 请输入有效金额、`errors.reason` 请填写申请原因（最多 200 字）
- `refundTickets` 命名空间：`title` 我的退款申请、`empty` 暂无退款申请、`ticket_no` 工单号、`order_no` 订单号、`expected_amount` 期望金额、`status` 状态、`reason` 申请原因、`reject_reason` 驳回原因、`created_at` 申请时间、`status.PENDING` 待处理、`status.APPROVING` 处理中、`status.APPROVED` 已通过、`status.REJECTED` 已驳回

- [ ] **Step 5: 运行测试与构建**

Run: `pnpm --filter @repo/web test && pnpm --filter @repo/web typecheck && pnpm --filter @repo/web lint`
Expected: 全部通过。

- [ ] **Step 6: 提交**

```bash
git add apps/web/src/features/orders apps/web/src/routes/_authenticated/orders.tsx apps/web/src/i18n/locales/zh-CN.ts apps/web/src/i18n/locales/en-US.ts apps/web/test/order-status.test.ts apps/web/test/orders-api.test.ts
git commit -m "feat(web): 用户订单页支持退款申请与查看申请记录"
```

---

### Task 11: 前端管理端退款申请工单（列表、通过金额确认与驳回）

**Files:**

- Modify: `apps/web/src/routes/_authenticated/admin.tsx`
- Create: `apps/web/src/routes/_authenticated/admin/refund-tickets.tsx`
- Create: `apps/web/src/features/admin/refund-tickets/api.ts`
- Create: `apps/web/src/features/admin/refund-tickets/refund-ticket-table.tsx`
- Create: `apps/web/src/features/admin/refund-tickets/approve-dialog.tsx`
- Create: `apps/web/src/features/admin/refund-tickets/reject-dialog.tsx`
- Modify: `apps/web/src/i18n/locales/zh-CN.ts`
- Modify: `apps/web/src/i18n/locales/en-US.ts`
- Modify: `apps/web/src/routeTree.gen.ts`（由 `pnpm --filter @repo/web build` 自动生成，禁止手写）
- Create: `apps/web/test/admin-refund-tickets-api.test.ts`

**Interfaces:**

- Produces（`features/admin/refund-tickets/api.ts`）：
  - `adminRefundTicketsQueryKey = ['admin', 'refund-tickets'] as const`、`adminRefundTicketsListQueryKey(query: RefundTicketListQuery)`
  - `getAdminRefundTicketsApi(query: RefundTicketListQuery): Promise<Paginated<AdminRefundTicketListItem>>`（拼接 `page`/`pageSize`，可选 `status`/`orderNo`）
  - `approveRefundTicketApi(id: string, input: ApproveRefundTicketInput): Promise<RefundTicketDto>` → `POST admin/refund-tickets/${encodeURIComponent(id)}/approve`
  - `rejectRefundTicketApi(id: string, input: RejectRefundTicketInput): Promise<RefundTicketDto>` → `POST admin/refund-tickets/${encodeURIComponent(id)}/reject`
- Produces：`/admin/refund-tickets` 路由（受 `_authenticated/admin` 布局的 `beforeLoad` 管理员校验保护）

- [ ] **Step 1: 写失败测试 `apps/web/test/admin-refund-tickets-api.test.ts`**

Mock `@/lib/api-client` 的 `apiGet`/`apiPost`：

- `getAdminRefundTicketsApi({ page: 2, pageSize: 20, status: 'PENDING', orderNo: 'TL1' })` 请求 `admin/refund-tickets?page=2&pageSize=20&status=PENDING&orderNo=TL1`；无过滤条件时不带 `status`/`orderNo`。
- `approveRefundTicketApi('id-1', { refundAmountCents: 500 })` POST `admin/refund-tickets/id-1/approve`；`rejectRefundTicketApi('id-1', { reason: '不符合' })` POST `admin/refund-tickets/id-1/reject`。

Run: `pnpm --filter @repo/web test admin-refund-tickets-api`
Expected: FAIL。

- [ ] **Step 2: 实现 API、表格与弹窗**

- `refund-ticket-table.tsx`：列：工单号、用户邮箱、订单号、期望金额、申请原因、状态（`PENDING` 黄 / `APPROVING` 蓝 / `APPROVED` 绿 / `REJECTED` 红）、申请时间、操作；props `tickets`、`onApprove(ticket)`、`onReject(ticket)`。操作列：`PENDING` 显示「通过」「驳回」；`APPROVING` 显示「继续处理」（触发 `onApprove` 以恢复/重试幂等审批）；其余状态无操作。
- `approve-dialog.tsx`：props `ticket: AdminRefundTicketListItem | null`、`open`、`onOpenChange`；打开时复用 `getRefundableApi(ticket.orderNo)`（来自 `features/admin/refunds/api`）展示可退金额、需扣积分、当前积分余额；金额输入默认 `centsToYuan(Math.min(ticket.expectedAmountCents, quote.refundableAmountCents))`；提交用 `yuanToCents` + `approveRefundTicketSchema.safeParse({ refundAmountCents })` 校验；`useMutation` 调 `approveRefundTicketApi(ticket.id, { refundAmountCents })`；成功 toast `admin.refund_ticket.approve_success`，并 `invalidateQueries` 刷新 `adminRefundTicketsQueryKey`、`adminOrdersQueryKey`、`adminRefundsQueryKey`（审批退款会改变订单状态并新增退款单）后关闭；失败 `toast.error(error.message)`。页面以 `key={actionTicket?.id ?? 'closed'}` 挂载。
- `reject-dialog.tsx`：驳回原因 textarea 必填，提交用 `rejectRefundTicketSchema.safeParse({ reason })` 校验；成功后 toast 并刷新 `adminRefundTicketsQueryKey`；失败展示错误。
- `routes/_authenticated/admin/refund-tickets.tsx`：沿用管理端退款页模式：`page`/`status`/`orderNo` 筛选（`ClearableInput` + 状态下拉 + 查询加载图标与 `TablePagination`）、`useQuery` 查工单；成功操作后列表刷新；挂载 `ApproveDialog` 与 `RejectDialog`。
- `routes/_authenticated/admin.tsx`：导航新增 `<Link to="/admin/refund-tickets">`，文案 `t('admin.nav.refund_tickets')`。

- [ ] **Step 3: 补充 i18n**

zh-CN / en-US 同步新增：

- `admin.nav.refund_tickets`: 退款申请 / `Refund Requests`
- `admin.refund_ticket` 命名空间：`title` 退款申请、`order_no_placeholder` 输入订单号查询、`user` 用户、`ticket_no` 工单号、`expected_amount` 期望金额、`reason` 申请原因、`approve` 通过、`reject` 驳回、`retry` 继续处理、`approve_title` 审批通过退款、`approve_amount` 退款金额（元）、`approve_submit` 确认退款、`approving` 处理中…、`approve_success` 退款成功、`reject_title` 驳回退款申请、`reject_reason` 驳回原因、`reject_reason_placeholder` 请填写驳回原因、`reject_submit` 确认驳回、`rejecting` 提交中…、`reject_success` 已驳回、`errors.amount` 请输入有效金额、`errors.reason` 请填写驳回原因（最多 200 字）、`status.PENDING` 待处理、`status.APPROVING` 处理中、`status.APPROVED` 已通过、`status.REJECTED` 已驳回

- [ ] **Step 4: 运行测试与构建**

Run: `pnpm --filter @repo/web test && pnpm --filter @repo/web typecheck && pnpm --filter @repo/web lint && pnpm --filter @repo/web build`
Expected: 全部通过，`routeTree.gen.ts` 自动加入 `/admin/refund-tickets`。

- [ ] **Step 5: 提交**

```bash
git add apps/web/src/routes/_authenticated/admin.tsx apps/web/src/routes/_authenticated/admin/refund-tickets.tsx apps/web/src/features/admin/refund-tickets apps/web/src/i18n/locales/zh-CN.ts apps/web/src/i18n/locales/en-US.ts apps/web/src/routeTree.gen.ts apps/web/test/admin-refund-tickets-api.test.ts
git commit -m "feat(web): 管理端新增退款申请工单列表与审批驳回"
```

---

## 验收清单

- [ ] 登录后顶部导航出现「我的订单」入口，页面只展示当前用户订单，可按状态筛选和翻页。
- [ ] `PENDING` 且未过期订单可点击「去支付」重新拉起支付宝收银台并复用现有实时支付成功提示；过期订单支付按钮禁用。
- [ ] `PENDING` 订单可取消：确认弹窗 → 订单变 `CLOSED` 且支付宝侧已关单；渠道已支付时订单同步为 `PAID` 并入账一次。
- [ ] 取消他人订单返回 404 `ORDER_NOT_FOUND`；非 `PENDING` 订单取消返回 409 `ORDER_STATUS_INVALID`；关单失败返回 502 `ORDER_CANCEL_FAILED` 且订单仍为 `PENDING`。
- [ ] 已支付/部分退款订单可提交退款申请（期望金额 + 原因），订单页下方可查看自己的退款申请状态、驳回原因与通过后的退款单号；重复待处理申请返回 409。
- [ ] 管理员后台新增退款申请页签：可按状态/订单号筛选，`PENDING` 工单可通过（复用可退额度确认实际退款金额、走 Phase 4 退款链路扣积分/渠道退款）或驳回（记录原因）；已通过/已驳回工单不可重复操作。
- [ ] `pnpm --filter @repo/shared test`、`pnpm --filter @repo/server test`、`pnpm --filter @repo/server test:integration`、`pnpm --filter @repo/web test`、各包 `typecheck`/`lint`、`@repo/web build` 全部通过。
