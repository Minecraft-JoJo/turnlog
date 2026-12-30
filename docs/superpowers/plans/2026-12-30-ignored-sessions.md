# Turnlog 已忽略会话 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 允许用户从前端常规统计和提醒中排除指定会话，单独查看、导出与恢复。

**Architecture:** 会话面板与提醒共用按 ID 保存的浏览器偏好。先划分常规与已忽略范围，再交给现有的按日筛选、统计与导出。

**Tech Stack:** Next.js 16、React 19、TypeScript、Vitest、Playwright。

**Spec:** [已忽略会话](../specs/2026-12-30-ignored-sessions-design.md)

## Global Constraints

OpenCode 只读，终端和既有 CSV 不变。仅在已有 3176 示例页和隔离的进程内夹具上做浏览器验证。当前会话实施和自审。

## Review Focus

- 同名不同 ID、改名和跨日；恢复原星标。
- 排除后项目选项、汇总、达标率和分页保持一致。
- 自动提醒排除已忽略项，恢复时保留确认记录。
- 存储失败、刷新和本机与示例隔离。
- 窄屏导航与行按钮可用，键盘操作后焦点可继续。

### Task 1: 忽略、查看和恢复

**Files:** `components/{useSessionIds.ts,SessionApp.tsx,Dashboard.tsx,Tables.tsx,SessionInfo.tsx,SessionAlerts.tsx}`、`app/*.css`、`tests/{dashboard,alerts,session-app}.test.tsx`、`e2e/*.spec.ts`、`README.md`、`docs/images/turnlog-overview.png`、`PRODUCT.md`、`HANDOFF.md`。

**Interfaces:** `ignored: ReadonlySet<string>`，`onIgnoreChange(id: string, ignore: boolean): boolean` 返回是否保存成功。常规与已忽略视图对同一 ID 互斥。

- [x] 在测试中忽略两个同名会话中的一个，核对可见 ID、汇总、项目、星标、日期、CSV、确认档位及存储隔离。对最后一条、存储被禁和窄屏增加用例。
- [x] 运行 `npm test -- tests/dashboard.test.tsx tests/session-app.test.tsx tests/alerts.test.tsx` 和示例浏览器用例，确认因缺少忽略功能失败。
- [x] 实现客户端偏好、四个视图、行与详情操作、提示和恢复。提醒调度使用未忽略的近期记录，保存原始确认档位。
- [x] 复验上述测试；运行 `npm test` 对照已暂停的启动器，`npm test -- --exclude tests/launcher.test.ts`、类型检查、零警告 lint、生产构建及浏览器验收。同步使用说明和交接单，按路径本地提交。
