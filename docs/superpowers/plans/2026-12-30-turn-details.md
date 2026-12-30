# Turnlog 轮次与面板交互 Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans. 按工作区规则由当前会话实施和自审。

**Goal:** 能从总数追溯输入来源，在任一会话标题旁复制，并在默认深色与自动警告下流畅切换面板。

**Architecture:** SQLite 工作线程区分 Shell 来源，汇总与导出共用字段。沿用现有客户端组件、原生对话框、CSS 与浏览器动画接口。

**Tech Stack:** Node.js 24、Next.js 16、React 19、Vitest、Playwright。

**Spec:** [轮次明细与面板交互](../specs/2026-12-30-turn-details-design.md)

## Global Constraints

保留用户已选的浅色和关闭警告。只读、无正文、示例隔离，达标门槛 2 / 15 不变。保留暂停的启动器测试。复用 3176，不让测试自动启动站点。

## Review Focus

1. 已关闭的警告刷新后不重启；无法使用本地存储时仍有默认值。
2. 工具输出、前台 Shell、后台启动和回传各按角色计算，不按行数统计。
3. 复制被拒绝或标题过长时仍能取到完整标题，不误开详情或确认警告。
4. 快速搜索、切日和弹窗退出不阻塞操作或丢焦点。
5. 窄屏不溢出，减少动态效果时仍有状态反馈。

### Task 1: 默认设置、输入来源与复制

**Files:** `server/{reader.mjs,check-local.mts}`、`lib/{sessions,demo}.ts`、`components/`、`app/{layout.tsx,globals.css,tables.css,dialog.css}`、`tests/`。

**Interfaces:** `HarnessCounts.shellReturns: number` 表示后台回传，前台为 `shell - shellReturns`。`CopyTitle({ title }: { title: string })` 共享复制交互。

- [ ] 更新测试，覆盖 `expect(开关).toBe("true")`、保存关闭、前台 1 / 回传 2 / 其他 1、导出与终端名称、标题原文和失败提示。
- [ ] `npm test -- --exclude tests/launcher.test.ts` 应在新增行为上失败。
- [ ] 修改默认值和统计显示，落实只读明细、复制状态与布局，保留既有深色逻辑和用户偏好。
- [ ] 同命令复验，所有在用功能通过；提交上述文件。

### Task 2: 面板动效和浏览器验收

**Files:** `app/*.css`、`components/`、`e2e/{panel,reader}.spec.ts`、`README.md`、`docs/images/`、`PRODUCT.md`、`HANDOFF.md`。

**Interfaces:** 使用 Task 1 的标题按钮与明细。切日时指示器滑动、筛选结果局部淡入，反馈时间约 120–240ms，弹窗退出短于进入。列表分页平滑滚动，减少动态效果时直接定位。

- [ ] 在已有示例服务上检查切日的动画事件、弹窗关闭和减少动态效果，旧界面应缺少切日过渡。
- [ ] 添加动效，验证 `expect(搜索框焦点).toBe(true)`、不同宽度无溢出、快速切换最终结果正确。
- [ ] 用 Edge 验证示例、复制与弹窗，更新两张虚构数据截图、README 与交接单。
- [ ] `npm test` 对照已知 3 项启动器失败；`npm test -- --exclude tests/launcher.test.ts`、`npm run typecheck`、`npm run lint -- --max-warnings=0`、`npm run build` 应通过。自审后提交。
