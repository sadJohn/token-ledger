---

name: commit-workflow
description: Apply the project commit and verification workflow, one task per commit with root cause notes. Use when finishing or committing changes. Do not use for exploratory read-only work.
---

# 提交与自检流程

## 节奏

- 每完成一个可独立描述的任务就提交一次，不把多个任务压成一个 commit。
- 阶段（Phase）结束时做一次全量自检，再进入下一阶段。
- 需要调整已提交但未推送的内容时，用 `git reset --soft HEAD~1` 后重改，不要额外提交一个「还原」commit。

## 提交前自检

按改动范围执行，全部通过才提交：

```bash
pnpm typecheck
pnpm lint
```

涉及 `packages/db`、支付、钱包、状态机时额外跑：

```bash
pnpm --filter @repo/server test
pnpm build
```

结果要贴关键输出（命令、通过项、耗时之外的失败信息），不能只说「已通过」。

## 提交信息

- 用 Conventional Commits：`feat|fix|refactor|test|chore|docs(scope): 摘要`。
- `scope` 用包名：`server`、`web`、`shared`、`db`、`root`。
- 修复类必须在正文写根因：触发条件、为什么会出现、如何验证不再复现；只写「修复 bug」不合格。
- 一个 commit 只包含同一主题的文件；无关格式化、锁文件变更单独提交。

## 边界

- 不把本地配置提交入库：`.trae/`、`.env`、`*.local`。
- 不擅自 `push`、`amend` 已推送提交或 `force push`。
- 提交前用 `git status` 与 `git diff --stat` 核对文件清单，确认没有夹带无关改动。
