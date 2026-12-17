---

name: alipay-sandbox
description: Integrate Alipay sandbox payment, notify verification, query, close and refund correctly with alipay-sdk. Use when touching payment or order modules. Do not use for non-Alipay payment providers.
---

# 支付宝沙箱接入

`alipay-sdk` 的字段名与网关地址极易记错，写代码前先按本清单核对，无法确认时查官方文档而不是猜。

## 依赖与初始化

- 只在支付模块安装：`pnpm --filter @repo/server add alipay-sdk`。
- 配置全部来自 `ConfigService`，禁止在代码里出现 `ALIPAY_PRIVATE_KEY` 字面量或默认值。
- 初始化参数：`appId`、`privateKey`（应用私钥 PKCS#8 PEM，保留真实换行）、`alipayPublicKey`（支付宝公钥，**不是**应用公钥）、`signType: 'RSA2'`、`gateway`、`timeout`。
- 沙箱网关以开放平台控制台当前展示为准（历史上为 `https://openapi-sandbox.dl.alipaydev.com/gateway.do` 与 `https://openapi.alipaydev.com/gateway.do`）；`PROJECT_SPEC.md` 里的 `https://alipaydev.com` 不是 API 网关，不能直接用。

## 下单（`alipay.trade.page.pay`）

- 只在服务端生成支付链接：`alipaySdk.pageExec(...)` / `pageExecute(...)`，私钥永不出现在浏览器。
- `bizContent` 必填 `out_trade_no`、`total_amount`（**元**字符串，两位小数）、`product_code: 'FAST_INSTANT_TRADE_PAY'`、`subject`。
- `notifyUrl` 与 `returnUrl` 通过 SDK 的 `notifyUrl` / `returnUrl` 选项传入，不要塞进 `bizContent`。
- 金额转换：内部「分」→ 支付宝「元」用 `new Big(cents).div(100).toFixed(2)`；反向用 `new Big(amount).times(100).toFixed(0)`。

## 异步通知

- 验签：`alipaySdk.checkNotifySign(postData)`，返回 `false` 直接拒绝，不写库。
- 通知体是 `application/x-www-form-urlencoded`，需 `urlencoded` 解析且保留原始字段顺序；验签依赖原始报文。
- 必须校验 `app_id`，用 `out_trade_no` 经 `payment_records` 反查订单后再校验 `total_amount`（转分后）与本地订单一致，禁止默认 `out_trade_no === order_no`。
- `trade_status` 只认 `TRADE_SUCCESS` / `TRADE_FINISHED`，其余记录后忽略。
- 处理成功返回纯文本 `success`（HTTP 200），且要在数据库事务 Commit 之后返回；返回其他内容支付宝会持续重试。
- 支付宝会重复通知，必须依赖 `lock:payment:${orderNo}` + `wallet_transactions` 唯一约束做幂等。

## 查单 / 关单 / 退款

- 查单：`alipaySdk.exec('alipay.trade.query', { bizContent: { out_trade_no } })`。
- 关单：`alipay.trade.close`，`bizContent.out_trade_no`。
- 退款：`alipay.trade.refund`，`bizContent` 含 `out_trade_no`、`refund_amount`（元）、`out_request_no`（取 `refund_no`）、`refund_reason`。
- 同一 `out_request_no` 重复请求视为同一笔退款；部分退款每次必须使用新的 `out_request_no`。
- 退款前先校验用户剩余积分足够扣回，退款成功后写 `refund_records` 与负向 `wallet_transactions`。

## 本地回调联调

- `notify_url` 必须是公网可访问的 HTTPS 绝对地址，不带 query、不带 fragment；用 cloudflared / ngrok 隧道指向本地服务。
- 每次隧道地址变化都要同步 `ALIPAY_NOTIFY_URL` 并重启服务，否则只会看到「回调未到达」。
- 沙箱买家账号与登录密码在开放平台的沙箱工具页生成，不写进仓库。

## 对账

- `alipay.data.dataservice.bill.downloadurl.query` 返回的是**文件下载 URL**（zip 内为 CSV），不是账单内容本身；需二次下载并解压解析。
- 沙箱环境常无真实账单，开发阶段用本地模拟账单生成器，但解析代码必须与真实 CSV 列名一致。

## 提交前

- 确认日志中不出现私钥、`raw_notify_payload` 之外的用户敏感信息。
- 验签失败、金额不一致、订单已 `CLOSED` 三条异常分支都要有对应测试或手工复现记录。
