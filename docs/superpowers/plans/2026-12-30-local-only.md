# Turnlog 本机检测实施计划

**目标**：按 [设计](../specs/2026-12-30-local-only-design.md) 取消原接入任务，保留本机轮次检测。

**架构与技术栈**：Next.js 16 页面直接调用 Node SQLite 工作线程。React 19 负责交互和刷新，TypeScript、Vitest 与 jsdom 离线验证。

## 约束和审查重点

当前会话独立完成，无 Git 仓库。禁止浏览站点或请求 API。只读、日期边界、示例隔离、首次/刷新失败、旧入口残留逐项核验。

### 1. 本机数据

- [x] `tests/page.test.tsx`、`tests/local.test.ts`：用合成数据验证页面直接取数、非本机请求拒绝、示例跳过读库、失败脱敏、拒绝网络路径。修改前 12 项新断言失败，3 项原有读库测试通过。
- [x] `app/page.tsx`、`server/local.ts`：在读取前限制来源；返回 `{today, sessions, updated}`，失败用 `sessions: null`。移除旧路由。页面和本地库测试 15 项全部通过。

### 2. 面板

- [x] `tests/dashboard.test.tsx`、`tests/session-app.test.tsx`、`tests/sessions.test.ts`：验证单一判定、星标、同日失败和跨日恢复、真实 CSV。旧实现 7 项失败，21 项通过。
- [x] `components/SessionApp.tsx`、`Dashboard.tsx`、`Tables.tsx`、`Metrics.tsx`、`SessionInfo.tsx`、`lib/sessions.ts` 和 `app/*.css`：仅使用 `assess`、`summarize`、`toCsv`，保留示例隔离与刷新，移除过时组件与样式。相关 28 项通过。

### 3. 直接在终端检测

- [x] `tests/local.test.ts`：运行独立进程，验证只输出两天汇总，失败时不创建库且退出码非零。两个用例在实现前失败，实现后通过；另核验空库与原文件字节不变。
- [x] `server/check-local.mts`、`package.json`：提供 `npm run check:local`，复用本机读库和判定，无需启动服务、浏览页面或请求接口。已在本机真实库验证汇总，不在项目内保存实际结果。

### 4. 离线验收

- [x] 更新 `e2e/reader.spec.ts` 和 `playwright.config.ts`，清理已取消功能的资源与测试。仅做离线检查。
- [x] `npm test` 49 项通过；`npm run typecheck`、`npm run lint -- --max-warnings=0`、`npm run build` 退出码均为 0。构建清单包含首页和框架错误页，已包含只读工作线程，未打包数据库。
- [x] 更新 `README.md`、`TASK.md` 和 `HANDOFF.md`，列出已验证结果与未执行项。已核验本地文档链接。

自审发现重复的 `demo` 参数可能误触发读库。新增两个失败用例并修复，含 `demo=1` 即使用示例。另已在内存中验证筛选后的 CSV 包括所有分页。浏览器端到端测试会打开站点，本次未运行。
