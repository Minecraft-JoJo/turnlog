# Turnlog Session Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. 本工作区只由当前会话实施和复验。

**Goal:** 只纳入有有效回复的会话，展示首次发送时间与 ID，扩大分页，按三个时点合并提醒。

**Architecture:** SQLite 读线程返回 `Session.firstAt`（毫秒），统计与提醒共用 `assess`。React 在筛选前处理本机警告，原生对话框要求确认，浏览器本地保存偏好与进度。

**Tech Stack:** Node 24、Next.js 16、React、TypeScript、Vitest、Edge。

**Spec:** [有效会话与警告](../specs/2026-12-30-session-alerts-design.md)

执行记录：当前目录无 Git，沿用本文件作为进度记录。第 1 步的 `firstAt` 供第 2 步显示、第 3 步计时，均为毫秒；第 4 步用同一字段验证端到端。原有 51 项通过，暂停的 Windows 启动器缺少实现，另有 3 项失败。用户确认有效工具步骤也算回复。

## Global Constraints

本机只读，不输出真实会话正文或标识。沿用输入 ≥ 2、AI 步骤 + 工具 ≥ 15。项目无 Git，以文件和复验结果交付。不改启动器。

## Review Focus

- 只有报错或尚无回复时不进入分母。
- 失败后重试从有效请求重新计时，跨午夜也使用实际毫秒差。
- 多页筛选和 CSV 结果一致，长 ID 在窄屏可见。
- 后台恢复只报最新一档，已达标或读取失败不误报。
- 警告待确认时新会话合并；确认后刷新不重复。

### 1. 有效会话

- [x] `tests/local.test.ts`、`tests/page.test.tsx`：缺回复返回 `[]`，重试从第二次请求开始，首条时间与最后更新不同。旧实现 6 项失败。
- [x] `server/reader.mjs`、`server/local.ts`、`lib/sessions.ts`、`lib/demo.ts`：按消息序号找首轮，传递 `firstAt: number`；终端、页面及读库 25 项测试通过，缓存前后行数一致。

### 2. 会话定位和分页

- [x] `tests/dashboard.test.tsx`、`tests/session-app.test.tsx`、`tests/sessions.test.ts`：上下页联动、ID 搜索、时间与跨页 CSV 在旧版共 4 项失败。
- [x] `components/{Dashboard,Tables,SessionInfo}.tsx`、`app/{tables,dialog}.css`、`lib/sessions.ts`：复用分页，显示 ID 及首条时间。55 项通过，类型通过。旧缓存无首发时间时强制重算，验证与新读取行数一致。

### 3. 计时与确认

- [x] `tests/alerts.test.tsx`：原先缺开关的 4 项失败，追加的状态更新测试先失败再通过。模拟时间验证 1/5/23 小时、跨日、合并、确认、刷新、后台、读库失败、示例隔离。
- [x] `lib/alerts.ts`、`components/SessionAlerts.tsx`、`components/SessionApp.tsx`、`components/Dashboard.tsx`、`app/dialog.css`：接入有效数据、Web Audio 提示音和 `alertdialog`。组件相关 21 项通过，类型与 ESLint 通过。

### 4. 验收

- [x] 更新 `e2e/reader.spec.ts`、`e2e/panel.spec.ts` 的本机夹具与分页预期。复用 3176，Edge 示例 6 项通过，另测合成数据和真实数据汇总。检查 320–1440px、明暗模式、声音节点、键盘与刷新。未另启 Playwright 服务。
- [x] `npm run check:local`、`npm run typecheck`、`npm run lint -- --max-warnings=0`、`npm run build` 通过。`npm test` 有 60 项通过、3 项既有启动器失败。独立核对首发时间与有效会话一致，当前会话自审。更新 `README.md`、`TASK.md`、`PRODUCT.md` 与 `HANDOFF.md`。
