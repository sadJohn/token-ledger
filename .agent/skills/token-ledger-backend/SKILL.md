---

name: token-ledger-backend
description: Enforce TokenLedger backend invariants for money, ledger, payment idempotency and API envelopes. Use when editing apps/server, packages/db or shared contracts. Do not use for pure UI styling.
---

# TokenLedger Backend Invariants

改动 `apps/server/**`、`packages/db/**`、`packages/shared/{schemas,errors}/**` 前先读本清单，逐条自检。

## 金额与时间

- 金额一律以「分」的整数（BIGINT）存储和传递；任何加减乘除走 `big.js`，禁止原生 `+ - * /` 与 `parseFloat`。
- 支付宝返回的 `total_amount` 是「元」字符串，转分时必须 `new Big(amount).times(100).toFixed(0)` 后再比对，禁止浮点解析。
- 数据库时间统一 UTC，出口格式化用 `dayjs` 并显式处理时区。

## 契约与响应

- DTO 先定义在 `packages/shared/schemas`（zod + `z.infer` 导出类型），`apps/server` 只消费；禁止在 controller 里内联 schema。
- Controller 只返回业务 data，响应信封由全局拦截器/异常过滤器生成，禁止手写 `{ code, message, data }`。
- 业务错误统一 `throw new BusinessException(ErrorCode.X, 'module.error.key', params)`；新增错误码必须同时补 `error-codes.ts`、`message-keys.ts` 与前后端语言包。
- 分页 `data` 固定 `{ items, total, page, pageSize }`，排序字段用 `z.enum([...])` 白名单，禁止自由字符串。
- 业务层禁止散读 `process.env`，只经 `ConfigService` 注入。

## 业务单号

- 纯函数 `buildOrderNo(prefix, time, seq)` 放在 `packages/shared`，可单测；Redis `INCR` 只在 `apps/server` 的 `OrderNoService`。
- Redis key 为 `seq:order:{yyyyMMdd}`、TTL 2 天；Redis 不可用直接抛业务异常，禁止静默降级。
- 数据库 `UNIQUE` 约束是最终兜底，冲突允许重试一次。

## 支付回调（顺序不可变）

1. `checkNotifySign` 验签，失败立即拒绝。
2. 核对 `app_id`，用 `out_trade_no` 经 `payment_records` 反查 `order_no`（禁止默认两者相等），再校验 `total_amount`（转分后）与本地订单一致。
3. 获取 Redis 锁 `lock:payment:${orderNo}`（回调、主动查单、超时关单共用）。
4. `db.transaction` 内 `SELECT ... FOR UPDATE` 锁定订单并校验状态机。
5. 钱包加款并写入 `wallet_transactions`，依赖 `UNIQUE(user_id, type, ref_no)` 兜底重复入账。
6. 事务 Commit 成功后才返回纯文本 `success`。

异常分支：订单已 `CLOSED` 却收到延迟支付回调时，禁止发放积分，记录告警并走人工审核或原路退回。

## 状态机

仅允许 `PENDING -> PAID`、`PENDING -> CLOSED`、`PAID -> REFUNDED`、`PAID -> PARTIALLY_REFUNDED`，其余跃迁一律拒绝并记日志。

## 积分扣减

```sql
UPDATE wallets
SET balance = balance - $amount, version = version + 1, updated_at = now()
WHERE user_id = $uid AND balance >= $amount;
```

影响行数为 0 即余额不足，直接抛业务异常；`wallet_transactions` 必须与扣减在同一事务内写入。

## 数据库变更

- Schema 只改 `packages/db/src/schema`，用 `drizzle-kit generate` 产出 `packages/db/drizzle` 下的迁移 SQL，再用 `drizzle-kit migrate` 应用。
- 本地依赖 `docker-compose.dev.yml` 的 Postgres/Redis，生产不依赖该文件。

## 提交前

`pnpm typecheck`、`pnpm lint` 通过，且涉及金额、状态机、回调链路的改动需附对应单测或复现证据。
