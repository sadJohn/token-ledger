---

name: ledger-concurrency-tests
description: Verify ledger balance, idempotency and payment state machine under concurrency with reusable test cases. Use when finishing wallet, order, payment or refund logic. Do not use for unrelated CRUD tests.
---

# 账本并发与幂等测试

资金相关模块完成时，按本清单补齐测试。核心断言是不变量，不是「跑通一次」。

## 必须始终成立的不变量

1. `wallets.balance == SUM(wallet_transactions.amount)`（按 user 聚合）。
2. `wallets.balance >= 0`，任何路径都不得为负。
3. `UNIQUE(user_id, type, ref_no)` 生效：同一业务单号不产生第二条同类流水。
4. 订单状态只走合法跃迁，非法跃迁抛错且不写流水。
5. 部分退款累计金额不超过订单金额，退款扣回积分不超过已发放积分。

## 必写用例

| 场景       | 做法                                        | 断言                                                      |
| ---------- | ------------------------------------------- | --------------------------------------------------------- |
| 并发扣减   | 余额 100、单价 30，`Promise.all` 并发 10 次 | 成功 3 次、失败抛余额不足、终态余额 10、流水 3 条         |
| 重复回调   | 同一 `out_trade_no` 并发 10 次 notify       | 只发放一次积分、只 1 条 `RECHARGE` 流水、其余幂等返回成功 |
| 顺序错乱   | 先关单任务，再收到支付成功回调              | 状态保持 `CLOSED`、不发积分、写异常记录                   |
| 事务原子性 | 扣减成功但写流水抛错                        | 余额与版本号回滚、无残留流水                              |
| 部分退款   | 对同一订单连续两次部分退款                  | 累计退款 ≤ 订单金额、积分累计扣回正确                     |
| 重试查单   | 主动查单命中已支付                          | 与 notify 幂等共用同一段逻辑，不重复入账                  |

## 实现要求

- 用真实 Postgres（`docker-compose.dev.yml`），不要 mock 数据库；行锁、唯一约束、事务行为无法被 mock 复现。
- Redis 锁用真实 `ioredis`；若用 mock，必须额外说明其不保证 `SET NX` 语义。
- 并发用 `Promise.all` / `Promise.allSettled`，不要用 `for await` 串行跑，否则测不出竞态。
- 每个用例独立清理数据，或用事务包裹后回滚；禁止依赖执行顺序。
- 金额比较用 `big.js` 的 `eq`，不用 `toBe` 比浮点。
- 建唯一索引后再跑用例，索引缺失时必须让测试失败，而不是静默通过。

## 运行与证据

```bash
pnpm --filter @repo/server test
```

提交时附上：用例名、并发数、终态余额与流水条数。仅说「测试通过」不算证据。
