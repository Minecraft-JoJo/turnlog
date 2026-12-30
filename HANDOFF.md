# Turnlog 交接单 · 2026-12-30

## 1. 当前要求

当前任务、进度、验收和待处理问题统一在本文件维护。[README.md](README.md) 仅面向项目使用者，保留功能、安装、操作、统计规则和常见问题。最新方案见 [轮次明细与面板交互](docs/superpowers/specs/2026-12-30-turn-details-design.md)。早期文档记录历史决策，当前行为以本文件为准。

- 本机 OpenCode V2 SQLite 只读统计，允许使用本机 Turnlog 面板。终端、概览、项目、筛选、详情和 CSV 共用口径，原始历史与已导出文件保持不变。旧的登录和平台接入任务已取消，不接入外部 API、线上判定或外部摘要。
- Windows 启动器已暂停。若用户后续明确恢复：希望轻量 EXE，复用已有运行时，交给默认浏览器查看，避免捆绑另一份浏览器。上次只留下 `tests/launcher.test.ts`，未交付启动器。
- README 已按独立项目编写，包含两张使用虚构会话的实际界面截图。`TASK.md` 仅保留指向本文件的入口。
- 没有偏好时用深色、开启本机自动警告。保留用户已选的浅色或关闭警告设置。用户已要求暂缓推送，等用户回来明确确认后再执行 `git push`。
- 面板中所有仍在执行或思考的有效主会话，均在原达标结果旁显示「在运行」。保留原统计范围、筛选、警告策略和 CSV 格式。
- 最新更正：达标条件为输入轮次 ≥ 2 轮且 AI 轮次 ≥ 15 轮。工具调用仅作独立统计，合计列只供参考，不参与判定。此规则优先于早期方案。

## 2. 已完成改动

- `server/check-local.mts`：在项目根目录执行 `npm run check:local` 即可检测本机，无需启动服务。只输出按天汇总的数字，读取失败返回非零退出码。
- `server/local.ts`：用 `process.getBuiltinModule("node:worker_threads")` 取 Worker，避免 Next 16.5.3 开发热更新时工作线程包装器报 `__dirname is not defined`。请保留项目根目录下的 `server/reader.mjs`。本机 3176 已验证可读。
- `server/reader.mjs`：只读 V2 SQLite，按 `seq` 查找用户发送后首个有效终答或工具步骤，跳过起始失败尝试，返回 `firstAt` 毫秒时间。拒绝 UNC 和 URI，缺少新计数的旧缓存会重算。线程关闭数据库后才返回结果，避免调用方提前清理临时文件。
- `app/page.tsx` 在本机来源检查后直接读取摘要。`components/SessionApp.tsx` 负责前台刷新、保留同日最后一次成功结果及示例隔离。删除了原数据路由、演示登录和判定文件读入。
- `lib/sessions.ts`、`components/`：ID 可见、可搜索，首发时间可排序、可导出。统一使用「输入轮次」「AI 轮次」。统计卡及两张表显示输入来源；详情、终端与新 CSV 区分前台 Shell 和后台回传。
- `components/CopyTitle.tsx`：列表、详情和警告可复制完整标题。失败时选中标题提示手动复制。`app/motion.css`、`components/Dashboard.tsx`、`components/useDialog.ts`：局部过渡、每页 25 条、翻页滚动、原生弹窗焦点恢复和减少动态效果。
- `lib/alerts.ts`、`components/SessionAlerts.tsx`、`components/SessionApp.tsx`：本机默认开启，只有保存的 `off` 会关闭；监测两天全部有效会话，满 1、5、23 小时读库复核，Web Audio 提示音，合并红色警告，按「确定」逐档记忆。后台限速、休眠、声音权限均受浏览器限制，恢复只补最新一档。
- `README.md`、`docs/images/turnlog-overview.png`、`docs/images/turnlog-alerts.png`：用内置虚构样本截取当前面板及警告，不使用真实数据库截图。`.gitignore` 排除本机缓存、SQLite 文件及 Turnlog 导出。
- `server/reader.mjs`、`server/local.ts`、`lib/sessions.ts`：将每次读取时的忙闲判断作为 `running` 布尔值传递给面板，不缓存运行状态，不暴露原始忙闲时间。`lib/demo.ts` 包含运行中的已达标和未达标示例。
- `components/SessionInfo.tsx`、`Tables.tsx`、`SessionAlerts.tsx`、`Dashboard.tsx`、`SessionApp.tsx` 和 `app/tables.css`：概览、星标、详情和警告显示「在运行」，与原达标状态独立。同日读取失败时警告和列表共用最后成功的快照，不触发新警告。会话离开统计范围后，仍打开的弹窗不再沿用旧运行标记。
- `lib/sessions.ts`：`assess` 只用 `users` 和 `answers`，返回两项差额。`activityTotal` 仅用于合计显示、排序和 CSV。汇总、项目、筛选、警告和终端沿用同一判定。
- 会话列表进度移到 AI 轮次列，详情、规则、警告和页脚按 AI 轮次显示。调整窄桌面的状态列宽，避免「AI 轮次不足」与首次发送时间重叠。更新了示例、测试、说明及两张虚构数据截图。

## 3. 验证范围

Node.js 24.18.0，OpenCode 2.6.7。独立只读查询核对有效会话与首发时间，未见差异。真实数据只核对汇总，无真实记录截图。按工作区规则由当前会话自审。

- `npm run check:local`、类型检查、零警告 ESLint、生产构建通过。生产跟踪清单包含读库线程，不含数据库。
- `npm test`：72 项统计与面板测试通过。遗留 `tests/launcher.test.ts` 的 3 项失败，缺少 `Turnlog.exe` 和 `launcher/service.cjs`。不要为使测试变绿删除这些用例。
- 已用旧版与当前代码对照：输入 2 轮时，14 轮 AI 加 1 次工具调用仍差 1 轮，15 轮 AI 且未调用工具达标。终端对照 2 轮 AI 加 13 次工具调用与 15 轮 AI 无工具调用。另核对 175 组计数的判定、差额、筛选、汇总与 CSV。
- 运行标记已核对首次无空闲时间、忙闲切换、时间相等、筛选、详情和未确认警告更新。本机临时比对 OpenCode 活动状态及面板各分页，未见差异；应用仍仅读取 SQLite。
- 复用 3176 和 Edge 运行 `e2e/panel.spec.ts` 9 项示例测试，覆盖 320–1440px、浅深色、动效与键盘操作。`e2e/reader.spec.ts` 5 项使用临时 SQLite、生产构建的 Next.js 请求处理器和 Playwright 进程内拦截，全部通过，未启动 3177 站点。另核对未达标筛选导出的 CSV 和 1、5、23 小时警告差额。
- 安装命令已用 `npm ci --dry-run --offline --no-audit --no-fund --ignore-scripts` 校验清单和锁文件，保留工作中的 `node_modules`。
- Git 仓库仅位于 `turnlog` 根目录，默认分支为 `main`，`origin` 指向 [Minecraft-JoJo/turnlog](https://github.com/Minecraft-JoJo/turnlog)。可用 `git status -sb` 和 `git ls-remote origin refs/heads/main` 核对跟踪关系和远端提交。认证交给本机 Git，禁止查看密钥或凭据。

## 4. 后续

AI 轮次修正与本地验证已完成。变更保留在 `feat/session-running`。用户确认可以推送后，先核对当前分支、工作区和远端 `main`，再按原计划合并到 `main`、推送并核对远端提交。不要强制推送。

面板运行标记已完成。用户确认的跨会话原句已转发并核验：仅发送给当时空闲、未达标的独立主会话，每个目标收到一次。未向运行或思考中的会话发送或排队。`cache/` 中的候选清单是历史快照，不要据此重发、提交或公开。

后续验证可用 `npm run check:local`、`npm test -- --exclude tests/launcher.test.ts`、`npm run typecheck`、`npm run lint -- --max-warnings=0` 和 `npm run build`。不要自动执行会启动站点的 Playwright 测试。

## 5. 统计与隐私

- 按本机今天和昨天、主会话最后更新时间归档。首条有效发送为统计和计时起点。未发消息、尚无有效 AI 回复、全程报错均不纳入。输入轮次 ≥ 2，且 AI 轮次 ≥ 15 才达标。
- `users` 为输入轮次，包含 `manual`、`shell` 和其他用户侧上下文。`shellReturns` 是 `shell` 中的后台回传，不能重复加到总数里。`synthetic` 中的持久模式提醒按系统消息排除。普通工具结果不计输入。`answers` 是 AI 轮次，包含 `finals` 终答和工具步骤。工具按完成或报错的 `call_id` 去重。`time_busy` 需与 `time_idle` 比较。
- 数据库不含逐次请求的最终消息列表，结果仅为本机推算。不要把系统提醒、工具调用总次数或输出行数直接当作输入。
- 不返回消息正文、工具输入输出和完整目录，不改动原库或已有导出。终端只显示汇总；本机面板及 CSV 含标题、项目和会话 ID，勿公开。
