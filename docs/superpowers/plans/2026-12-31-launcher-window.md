# Turnlog 启动器窗口 Implementation Plan

**Goal:** [可见的服务控制窗口，关窗隐藏至托盘，退出程序或强制结束进程后回收本次服务树](../specs/2026-12-31-launcher-window-design.md)。

**Architecture:** Windows Forms 控制原有服务；Windows 作业对象持有 Node.js 子进程。标准输入用于绑定后启动及正常停止，标准输出传递就绪状态。继续使用系统默认浏览器。

## Global Constraints

不影响独立进程。测试使用隔离目录与回环端口；验收后仅切换已授权的旧版实例。当前会话完成实现与自审。

## Review Focus

窗口可见，重复启动复用实例，最小化或关窗后服务继续，托盘退出及任务管理器强制结束均清理子进程，浏览器独立；启动期间和端口冲突时不打开其他站点。

### Task 1: 窗口与进程生命周期

- [x] `tests/launcher-window.ps1`、`tests/launcher.test.ts`：复现旧版无窗口和启动前未等待父进程的问题；验收窗口按钮、重启、异常终止及子进程回收。
- [x] `launcher/Turnlog.cs`、`launcher/ServiceProcess.cs`、`launcher/service.cjs`、`launcher/build.mjs`：实现可见窗口、启动握手和 Windows 作业对象，保留离线自检与托盘。先编译到隔离目录。
- [x] 运行 `npm test`、`npm run test:launcher`、`--self-test`、类型检查和 ESLint；检查实际界面。再切换已授权的旧版实例，确认正式窗口和实际服务进程对应。
- [x] 更新 `README.md`、`PRODUCT.md`、`HANDOFF.md`，按路径本地提交，复查分支。

### Task 2: 关窗保留服务，托盘退出程序

- [x] `tests/launcher-window.ps1`：用真实窗口复现关窗后进程消失，检查托盘、原服务连接和窗口恢复。
- [x] `launcher/Turnlog.cs`：区分隐藏与退出，恢复隐藏的窗口，修改操作提示。
- [x] 验证运行中、启动中和已停服时的关窗行为，托盘退出、强制结束、自检和真实面板连接。
- [x] 同步文档及截图，回归测试并检查本地分支。
