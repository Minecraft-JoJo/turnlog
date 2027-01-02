# Turnlog 交接单 · 2027-01-02

## 1. 当前要求

当前任务、进度、验收和待处理问题统一在本文件维护。[README.md](README.md) 仅面向项目使用者，保留功能、安装、操作、统计规则和常见问题。最新方案见 [Windows 启动器窗口](docs/superpowers/specs/2026-12-31-launcher-window-design.md)、[已忽略会话](docs/superpowers/specs/2026-12-30-ignored-sessions-design.md) 和 [会话日历](docs/superpowers/specs/2026-12-30-session-calendar-design.md)。早期文档记录历史决策，当前行为以本文件为准。

- 本机 OpenCode V2 SQLite 只读统计，允许使用本机 Turnlog 面板。终端、概览、项目、筛选、详情和 CSV 共用口径，原始历史与已导出文件保持不变。旧的登录和平台接入任务已取消，不接入外部 API、线上判定或外部摘要。
- 双击根目录的 `Turnlog.exe` 显示 Windows 主窗口，调用本机 Node.js，面板就绪后交给默认浏览器打开。**最新要求：点 × 或按 Alt+F4 隐藏到右下角托盘，进程和服务继续运行。右键托盘图标选择「退出 Turnlog」才完全退出。** 强制结束启动器进程仍清理本次服务及构建子进程。启动器使用 `127.0.0.1:3178`，与命令行 `3176` 相互独立，浏览器偏好也按端口分开。不要引入 Electron。
- README 包含启动器窗口截图和三张使用虚构会话的面板截图。`TASK.md` 仅保留指向本文件的入口。
- 没有偏好时用深色、开启本机自动警告。保留用户已选的浅色或关闭警告设置。
- 面板中所有仍在执行或思考的有效主会话，均在原达标结果旁显示「在运行」。保留原统计范围、筛选、警告策略和 CSV 格式。
- 最新更正：达标条件为输入轮次 ≥ 2 轮且 AI 轮次 ≥ 15 轮。工具调用仅作独立统计，合计列只供参考，不参与判定。此规则优先于早期方案。
- 面板可选择任意本机日期。点击标题旁的日期打开月历，提供「前一天」「今天」「后一天」。默认跟随今天，指定日刷新后保留。切日保留视图和星标，清空筛选并回到第一页。警告和终端仍只检查今天、昨天。
- 切换面板时只对统计和列表做局部淡入淡出，旧内容淡出后不可重新出现。开关弹窗及长短列表切换时，顶栏和正文的水平位置、宽度保持不变。
- 用户选择忽略后移出前端常规统计。概览、项目、星标列表、常规 CSV 和自动警告都排除已忽略 ID；「已忽略」按最后更新日单独筛选、统计、查看和导出。手动恢复后保留原星标和已确认提醒。不要自动忽略任何真实会话，终端仍汇总所有有效会话。
- 本机会话详情弹窗底部提供「在 OpenCode 中打开」链接（`opencode://session/<id>`），用于直接唤起或切换到 OpenCode 桌面端对应会话；示例模式与不符合 OpenCode ID 规则的会话不显示该按钮。

## 2. 已完成改动

- `launcher/Turnlog.cs`：原生 Windows Forms 窗口显示状态、可复制地址和打开面板、停止或启动服务按钮。普通关窗只隐藏，双击 EXE 或托盘图标唤回原窗口，保留原服务状态。托盘「退出 Turnlog」调用 `Application.Exit()`，自检及系统关机也可正常退出。冲突、构建失败和意外退出可原地重试。浏览器由窗口调用系统默认程序打开。
- `launcher/ServiceProcess.cs`、`launcher/service.cjs`：本次 Node.js 进程加入启用 `KILL_ON_JOB_CLOSE` 的 Windows 作业对象后才收到启动信号。首次缺少 `.next/BUILD_ID` 时自动构建，报告构建、启动和就绪。正常停止先关闭输入管道，作业对象负责清理残余子进程，强制结束时由 Windows 回收整棵服务进程树。更新面板源码后先退出再运行 `npm run build`。
- `launcher/build.mjs`：`npm run build:launcher` 用系统 .NET Framework 的 C# 编译器、项目现有的 sharp 和 `public/turnlog.svg` 生成 `Turnlog.exe`。修改启动器源码后应同步重新编译。保持 EXE 与项目文件一起使用，不打包 Node.js、Electron 或浏览器。
- `server/check-local.mts`：在项目根目录执行 `npm run check:local` 即可检测本机，无需启动服务。只输出按天汇总的数字，读取失败返回非零退出码。
- `server/local.ts`：用 `process.getBuiltinModule("node:worker_threads")` 取 Worker，避免 Next 16.5.3 开发热更新时工作线程包装器报 `__dirname is not defined`。请保留项目根目录下的 `server/reader.mjs`。本机 3176 已验证可读。
- `server/reader.mjs`：只读 V2 SQLite，按 `seq` 查找用户发送后首个有效终答或工具步骤，跳过起始失败尝试，返回 `firstAt` 毫秒时间。拒绝 UNC 和 URI，缺少新计数的旧缓存会重算。线程关闭数据库后才返回结果，避免调用方提前清理临时文件。
- `app/page.tsx` 在本机来源检查后直接读取摘要。`components/SessionApp.tsx` 负责前台刷新、保留同日最后一次成功结果及示例隔离。删除了原数据路由、演示登录和判定文件读入。
- `lib/sessions.ts`、`components/`：ID 可见、可搜索，首发时间可排序、可导出。统一使用「输入轮次」「AI 轮次」。统计卡及两张表显示输入来源；详情、终端与新 CSV 区分前台 Shell 和后台回传。
- `components/CopyTitle.tsx`：列表、详情和警告可复制完整标题。失败时选中标题提示手动复制。`app/motion.css`、`components/Dashboard.tsx`、`components/useDialog.ts`：局部过渡、每页 25 条、翻页滚动、原生弹窗焦点恢复和减少动态效果。
- `lib/alerts.ts`、`components/SessionAlerts.tsx`、`components/SessionApp.tsx`：本机默认开启，只有保存的 `off` 会关闭；监测两天内未被忽略的有效会话，满 1、5、23 小时读库复核，Web Audio 提示音，合并红色警告，按「确定」逐档记忆。后台限速、休眠、声音权限均受浏览器限制，恢复只补最新一档。
- `README.md`、`docs/images/turnlog-overview.png`、`docs/images/turnlog-alerts.png`：用内置虚构样本截取当前面板及警告，不使用真实数据库截图。`.gitignore` 排除本机缓存、SQLite 文件及 Turnlog 导出。
- `server/reader.mjs`、`server/local.ts`、`lib/sessions.ts`：将每次读取时的忙闲判断作为 `running` 布尔值传递给面板，不缓存运行状态，不暴露原始忙闲时间。`lib/demo.ts` 包含运行中的已达标和未达标示例。
- `components/SessionInfo.tsx`、`Tables.tsx`、`SessionAlerts.tsx`、`Dashboard.tsx`、`SessionApp.tsx` 和 `app/tables.css`：概览、星标、详情和警告显示「在运行」，与原达标状态独立。同日读取失败时警告和列表共用最后成功的快照，不触发新警告。会话离开统计范围后，仍打开的弹窗不再沿用旧运行标记。
- `lib/sessions.ts`：`assess` 只用 `users` 和 `answers`，返回两项差额。`activityTotal` 仅用于合计显示、排序和 CSV。汇总、项目、筛选、警告和终端沿用同一判定。
- 会话列表进度移到 AI 轮次列，详情、规则、警告和页脚按 AI 轮次显示。调整窄桌面的状态列宽，避免「AI 轮次不足」与首次发送时间重叠。更新了示例、测试、说明及两张虚构数据截图。
- `app/page.tsx`、`lib/sessions.ts`、`server/local.ts`、`server/reader.mjs`：校验 `?date=YYYY-MM-DD`，按本地零时读取指定日和警告需要的两天，跳过中间日期。并发请求区分日期。非法、重复或缺失参数回到今天。
- `components/SessionDate.tsx`、`Dashboard.tsx`、`SessionApp.tsx`、`lib/demo.ts`、`app/globals.css`：周一起始的月历，支持按年、月翻页和键盘操作。快捷按钮按最近一次点击累积步数。星标仅存 ID，不清理快照外的星标。读库失败不跨日复用旧结果，历史记录不触发过期警告。更新规则、文档、概览和月历截图。
- `app/motion.css`：关闭额外的整页快照，面板组仅取消尺寸动画，保留淡出终态。`app/globals.css`：根元素预留传统滚动条的宽度，调整窄屏标题和间距。`e2e/panel.spec.ts`：让无头浏览器显示原生滚动条，检查旧快照最终透明度、主界面对齐和标题换行。
- `components/useSessionIds.ts`：星标和忽略复用按 ID 存储及跨标签页同步逻辑，沿用原星标键。忽略键为 `turnlog:local:ignored:v1` 和 `turnlog:demo:ignored:v1`。写入前重新读取以保留其他标签的操作，不清理未加载日期的 ID。写入失败时保留当前页面的操作。
- `Dashboard.tsx`、`Tables.tsx`、`SessionInfo.tsx`、`app/*.css`：会话行和详情可忽略或恢复，顶部加入「已忽略」，按视图划分数据后再筛选、汇总、分页和导出。会话移走后更新项目选项、页码和键盘焦点。`SessionApp.tsx`、`SessionAlerts.tsx`：到点刷新和新警告使用排除忽略项的近期会话；其他标签忽略时移除对应的待确认警告，保留并同步已确认档位。
- `lib/sessions.ts`、`components/SessionInfo.tsx`、`app/dialog.css`：新增 `openCodeSessionUrl`（按 OpenCode Desktop 2.6.7 校验规则 `^ses[A-Za-z0-9._-]+$`、长度 ≤ 256 且不含 `..` 生成 `opencode://session/<id>`）；在详情弹窗底部加入 `.detail-actions` 操作栏，本机有效会话显示「在 OpenCode 中打开」按钮，示例模式和非法 ID 不显示。

## 3. 验证范围

Node.js 24.18.0，OpenCode 2.6.7。独立只读查询核对有效会话与首发时间，未见差异。真实数据只核对汇总，无真实记录截图。按工作区规则由当前会话自审。

- `npm run check:local`、类型检查、零警告 ESLint、生产构建通过。生产跟踪清单包含读库线程，不含数据库。`Turnlog.exe --self-test` 退出码为 `0`。
- `npm test`：101 项通过（含 2 项 OpenCode 会话跳转测试和 5 项启动器测试）。`npm run build:launcher` 生成 17.5 KiB Windows GUI 程序。`npm run test:launcher` 需要有系统托盘的 Windows 桌面，使用独立目录、真实窗口和两级 Node.js 测试进程，验证最小化、复用、停服、冲突、崩溃重启、启动及运行中关窗隐藏、托盘恢复、菜单退出、强制结束和端口回收。另核对原生 Tab 导航、窗口显示和真实 3178 端口冲突提示。
- 新关窗行为已用正式 EXE 验证：发送系统关窗命令后窗口隐藏，托盘图标仍注册，GUI 与服务 PID 不变，3178 示例页 HTTP 200。模拟托盘双击和重复启动均唤回原窗口。调出真实托盘菜单并发送「退出 Turnlog」对应的命令后，两进程退出，3178 可重新绑定。
- 独立安装依赖后，真实 Next.js 首次构建中强制结束窗口，确认服务及构建进程均退出，随后重新构建自检成功。正式 EXE 从项目外运行 `--self-test` 退出码为 0，使用临时回环端口，检查启动和正常退出，不打开浏览器。切换后核实仅有一个窗口，3178 的监听进程是其直接子进程，默认浏览器已连接，示例页面 HTTP 200。
- 已用旧版与当前代码对照：输入 2 轮时，14 轮 AI 加 1 次工具调用仍差 1 轮，15 轮 AI 且未调用工具达标。终端对照 2 轮 AI 加 13 次工具调用与 15 轮 AI 无工具调用。另核对 175 组计数的判定、差额、筛选、汇总与 CSV。
- 运行标记已核对首次无空闲时间、忙闲切换、时间相等、筛选、详情和未确认警告更新。本机临时比对 OpenCode 活动状态及面板各分页，未见差异；应用仍仅读取 SQLite。
- 复用 3176 和 Edge 运行 `e2e/panel.spec.ts` 14 项示例测试，覆盖 320–1440px、浅深色、动效、键盘选日和无障碍检查。用生产构建的 Next.js 请求处理器和 Playwright 进程内拦截复验 14 项示例和 `e2e/reader.spec.ts` 8 项临时库测试，全部通过，未启动 3177 站点。验证了闰日、跨月连点、刷新、星标和历史 CSV；另按四个时区核对自然日偏移。
- 忽略功能已覆盖同名不同 ID、改名跨日、恢复星标、写入受限、常规与单独导出、跨标签同步、到点警告及末页移除。修复 801px 示例顶栏溢出 4px 和末页移除后焦点落在屏幕外的问题。额外检查「已忽略」深色桌面与浅色手机的 WCAG A/AA，未发现自动检查违规。
- 修复前，200ms 的面板淡出结束时，250ms 的整页过渡仍在，旧图不透明度从接近 0 跳回 1。1440px 窗口打开规则会使主界面右移 7.5px。修复后旧图终态为 0，横移为 0；浅深色共 14 次切换逐帧检查、5 种宽度下滚动后开关详情的焦点和位置检查通过。
- 安装命令已用 `npm ci --dry-run --offline --no-audit --no-fund --ignore-scripts` 校验清单和锁文件，保留工作中的 `node_modules`。
- Git 仓库仅位于 `turnlog` 根目录，默认分支为 `main`，`origin` 指向 [Minecraft-JoJo/turnlog](https://github.com/Minecraft-JoJo/turnlog)。可用 `git status -sb` 和 `git ls-remote origin refs/heads/main` 核对跟踪关系和远端提交。认证交给本机 Git，禁止查看密钥或凭据。

## 4. 后续

已切换到带主窗口、关窗隐藏至托盘的 `Turnlog.exe`。地址、浏览器存储键和数据库保持不变。服务仍绑定启动器进程，隐藏窗口时不销毁进程。此任务已完成，无需重复切换。后续如需重新部署，先核对进程、端口归属和授权，勿按进程名批量停止 Node.js。

已核对 GitHub：会话日历（`57e604f`）、面板闪烁和横跳修复（`6f1ddb1`）、已忽略会话（`0312118`）和 Windows 启动器及托盘（`5b52c06`）已推送至 `feat/session-calendar`。本次会话跳转沿用该分支。`main` 仍为 `f897d61`，已包含 AI 轮次修正（`747df8c`）。未授权合并、推送其他分支或强制推送。

已实测「在 OpenCode 中打开」可重新打开已关闭的历史会话。多个 OpenCode 窗口同时运行时，目标会话可能在另一个窗口中打开；用户已确认跳转正常。

面板运行标记已完成。用户确认的跨会话原句已转发并核验：仅发送给当时空闲、未达标的独立主会话，每个目标收到一次。未向运行或思考中的会话发送或排队。`cache/` 中的候选清单是历史快照，不要据此重发、提交或公开。

后续验证可用 `npm run check:local`、`npm test`、`npm run typecheck`、`npm run lint -- --max-warnings=0` 和 `npm run build`。Windows 桌面检查用 `npm run test:launcher`；自检用 `(Start-Process .\Turnlog.exe -ArgumentList '--self-test' -PassThru -Wait).ExitCode`，预期 `0`。正式 EXE 运行时可先用 `npm run build:launcher -- Turnlog.next.exe` 编译候选文件，再用 `npm run test:launcher -- -Exe .\Turnlog.next.exe` 验证。不要自动执行会启动站点的 Playwright 测试。

## 5. 统计与隐私

- 按主会话最后更新时间归到本机自然日，面板查询任意单日，警告和终端保留最近两天。首条有效发送为统计和计时起点。未发消息、尚无有效 AI 回复、全程报错均不纳入。输入轮次 ≥ 2，且 AI 轮次 ≥ 15 才达标。
- `users` 为输入轮次，包含 `manual`、`shell` 和其他用户侧上下文。`shellReturns` 是 `shell` 中的后台回传，不能重复加到总数里。`synthetic` 中的持久模式提醒按系统消息排除。普通工具结果不计输入。`answers` 是 AI 轮次，包含 `finals` 终答和工具步骤。工具按完成或报错的 `call_id` 去重。`time_busy` 需与 `time_idle` 比较。
- 数据库不含逐次请求的最终消息列表，结果仅为本机推算。不要把系统提醒、工具调用总次数或输出行数直接当作输入。
- 不返回消息正文、工具输入输出和完整目录，不改动原库或已有导出。终端只显示汇总；本机面板及 CSV 含标题、项目和会话 ID，勿公开。
