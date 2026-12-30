# Turnlog 会话日历 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 面板可以从月历或三个快捷按钮查看任意一天的会话。

**Architecture:** 服务端验证 `?date=YYYY-MM-DD`，最新两天和指定日共用一次只读事务。面板显示所选日，提醒只用最新两天。

**Tech Stack:** Next.js 16.5.3、React 19、Node SQLite、Vitest、Playwright。

**Spec:** [会话日历](../specs/2026-12-30-session-calendar-design.md)

## Global Constraints

本机只读，示例隔离，保留终端两天汇总和现有计数。只在已有服务或进程内验证浏览器交互，截图限虚构数据。当前会话执行和自审。

## Review Focus

- 无效日期或重复参数回到今天。
- 跨年、闰日与午夜边界无偏移；查询不带出间隔日期。
- 切换日期遇到读库失败，不显示或导出另一日的结果。
- 打开历史记录时保留近期警告、跨日星标。
- 窄屏和键盘均可选日、取消、返回今天。

### Task 1: 本机按日期读取

**Files:** `lib/sessions.ts`、`server/local.ts`、`server/reader.mjs`、`app/page.tsx`、`components/SessionApp.tsx`、`tests/{local,page,alerts}.test.*`

**Interfaces:** `readLocal(file?, now?, day?: string): Promise<Session[]>`；页面快照增加 `day`，提醒以 `today` 为准。

- [ ] 写测试：`expect(ids).toEqual(["cur","past"])`，并发读取未来、检查闰日与错误参数、排除历史警告。
- [ ] `npm test -- tests/local.test.ts tests/page.test.tsx tests/alerts.test.tsx` 应先因未支持选日而失败。
- [ ] 校验日期并传入快照；用本地相邻零时构造半开区间，按查询范围合并请求；隔离警告和失败快照。
- [ ] 重跑上述测试，确认通过，按路径提交。

### Task 2: 月历、快捷操作和验证

**Files:** `components/{Dashboard,SessionApp,SessionInfo,SessionDate}.tsx`、`lib/demo.ts`、`app/{globals.css,loading.tsx}`、`tests/{sessions,dashboard,session-app}.test.*`、`e2e/*.spec.ts`、`README.md`、`PRODUCT.md`、`HANDOFF.md`

**Interfaces:** `day: string`、`today: string`、`onDayChange(day: string): void`，共用任务 1 的日期格式。

- [ ] 写交互测试：`expect(day).toBe("2024-02-29")`，核对前后一天、今天、空日、星标、错误、刷新及导出。
- [ ] `npm test -- tests/dashboard.test.tsx tests/session-app.test.tsx tests/sessions.test.ts` 应先因缺少月历和快捷按钮而失败。
- [ ] 实现月历与三个按钮，本机用 `router.replace`，示例在浏览器内按日更新。保留星标，调整窄屏和规则文案。
- [ ] 重跑上述测试，核对桌面和手机虚构数据，更新文档与交接单，按路径提交。

## 验收

- [ ] `npm test` 仅允许交接单记录的三项启动器失败；`npm test -- --exclude tests/launcher.test.ts` 全通过。
- [ ] `npm run typecheck`、`npm run lint -- --max-warnings=0`、`npm run build`、`npm run check:local` 和 `git diff --check` 通过。复查改动范围和隐私。
