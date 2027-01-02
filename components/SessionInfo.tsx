import {
  Activity, Archive, ArchiveRestore, BookOpen, Boxes, Check, CircleAlert, CircleCheck, ExternalLink,
  FlaskConical, Folder, GraduationCap, Info, Star, X,
} from "lucide-react";
import { assess, formatFirstAt, limits, openCodeSessionUrl, otherInputs, statusLabels, type Session, type Status } from "../lib/sessions";
import { CopyTitle } from "./CopyTitle";
import { useDialog } from "./useDialog";

const projects: Record<string, { Icon: typeof BookOpen; tone: string }> = {
  LumiMD: { Icon: BookOpen, tone: "blue" },
  AI_teach: { Icon: GraduationCap, tone: "violet" },
  AI_test: { Icon: FlaskConical, tone: "orange" },
  Turnlog: { Icon: Boxes, tone: "teal" },
};

export function Project({ name }: { name: string }) {
  const { Icon, tone } = Object.hasOwn(projects, name) ? projects[name] : { Icon: Folder, tone: "blue" };
  return (
    <span className="project-name" title={name}>
      <span className={`project-icon ${tone}`}><Icon size={16} /></span>
      <span>{name}</span>
    </span>
  );
}

export function RunningLabel() {
  return <span className="running-label"><Activity size={14} aria-hidden />在运行</span>;
}

export function StateLabel({ status, running }: { status: Status; running: boolean }) {
  const Icon = status === "pass" ? CircleCheck : CircleAlert;
  return (
    <>
      <span className={`badge ${status}`}><Icon size={14} />{statusLabels[status]}</span>
      {running && <RunningLabel />}
    </>
  );
}

export function StarButton({ row, starred, toggle }: {
  row: Session; starred: boolean; toggle: () => void;
}) {
  const action = starred ? "取消星标" : "星标";
  return (
    <button className="star icon-btn" aria-pressed={starred} title={action}
      aria-label={`${action}：${row.title}`} onClick={toggle}>
      <Star size={17} fill={starred ? "currentColor" : "none"} />
    </button>
  );
}

export function IgnoreButton({ row, ignored, onMove, detail = false }: {
  row: Session; ignored: boolean; onMove: (id: string) => void; detail?: boolean;
}) {
  const action = ignored ? "恢复" : "忽略";
  const Icon = ignored ? ArchiveRestore : Archive;
  return (
    <button className={detail ? "control ignore-detail" : "icon-btn ignore-row"}
      aria-label={detail ? undefined : `${action}：${row.title}`}
      title={ignored ? "恢复到会话概览" : "忽略会话，移出常规统计和自动警告"}
      onClick={() => onMove(row.id)}>
      <Icon size={17} aria-hidden />{detail && `${action}会话`}
    </button>
  );
}

function Criterion({ name, count, limit, missing, children }: {
  name: string; count: number; limit: number; missing: number; children: React.ReactNode;
}) {
  return (
    <section className={`criterion ${missing ? "incomplete" : ""}`}>
      <h3>{name}<span>{count} / {limit}</span></h3>
      <progress value={Math.min(count, limit)} max={limit} aria-label={name} />
      {children}
      <strong>{missing ? <><CircleAlert size={15} />还差 {missing} 轮</> : <><Check size={15} />已达标</>}</strong>
    </section>
  );
}

function Details({ row }: { row: Session }) {
  const { status, missingUsers, missingAnswers } = assess(row);
  return (
    <>
      <div className="detail-title">
        <div className="title-line"><h2 id="dialog-title">{row.title}</h2><CopyTitle title={row.title} /></div>
        <StateLabel status={status} running={row.running} />
      </div>
      <div className="detail-meta"><Project name={row.project} /><span>更新 {row.day} {row.time}</span></div>
      <p>首次发送 <time dateTime={new Date(row.firstAt).toISOString()}>{formatFirstAt(row.firstAt)}</time></p>
      <p className="session-id">会话 ID <code>{row.id}</code></p>
      <Criterion name="输入轮次" count={row.users} limit={limits.users} missing={missingUsers}>
        <dl className="input-details">
          <div><dt>用户轮次</dt><dd>{row.manual} 轮</dd></div>
          <div><dt>Shell 输出</dt><dd>{row.shell} 次</dd>
            <dd>前台 {row.shell - row.shellReturns} 次 · 后台回传 {row.shellReturns} 次</dd>
          </div>
          <div><dt>其他输入</dt><dd>{otherInputs(row)} 轮</dd>
            {otherInputs(row) > 0 && <dd>技能、目录切换等用户侧上下文</dd>}
          </div>
        </dl>
      </Criterion>
      <Criterion name="AI 轮次" count={row.answers} limit={limits.answers} missing={missingAnswers}>
        <p>AI 轮次 {row.answers}（终答 {row.finals}，工具步骤 {row.answers - row.finals}）</p>
        <p>工具调用 {row.tools} 次，单独统计，不计入达标轮次。</p>
      </Criterion>
    </>
  );
}

function Rules() {
  return (
    <div className="rules">
      <h2 id="dialog-title">统计规则</h2>
      <p>按 OpenCode Harness 的消息角色在本机推算。同一会话须同时满足以下两个条件。达标率按当前筛选的全部会话计算。</p>
      <h3>输入轮次 ≥ {limits.users} 轮</h3>
      <p>输入轮次 = 用户轮次 + Shell 输出次数 + 其他输入。</p>
      <p>用户每手动提交一次计 1 轮。每条前台 Shell 消息或后台回传计 1 轮，后台启动和输出行数不另计。</p>
      <p>其他输入包括以用户角色加入的指令、技能、目录切换和子任务结果等。普通工具结果、系统时钟和期限提醒不计入。</p>
      <h3>AI 轮次 ≥ {limits.answers} 轮</h3>
      <p>每次终答或有效的 AI 工具步骤计 1 轮。同一步调用 3 个工具，仍只计 1 轮 AI。工具调用次数和「AI + 工具」合计仅供参考，不参与达标判定。</p>
      <h3>日期与范围</h3>
      <p>只统计用户发送消息后有有效 AI 回复的主会话。正常文字回答或有效工具步骤都算。开头报错后重新提交，从首个获得有效回复的请求开始计数和计时。</p>
      <p>按最后更新时间归到本机对应日期。点击标题旁的日期可打开日历。顶部统计和导出跟随所选日期和筛选条件，折线从左到右显示最近 12 个会话的数值。</p>
      <p>「在运行」表示上次刷新时会话仍在执行或思考。达标状态按当时的轮次单独计算。</p>
      <h3>已忽略</h3>
      <p>忽略后，会话从概览、项目统计、星标、常规导出和自动警告中移除。可在「已忽略」按日期查看、单独导出或恢复。恢复后保留原星标。</p>
      <p>忽略设置按会话 ID 保存在当前浏览器中，重名会话互不影响。OpenCode 原始记录和终端汇总保持不变。</p>
      <h3>自动警告</h3>
      <p>本机面板默认开启，可在顶部关闭。请保持页面打开。首次有效发送满 1、5、23 小时时，检查今天和昨天未被忽略的未达标会话，包含筛选外的会话。多项合并提醒，点「确定」确认当前档。浏览器休眠后只补最近一档。声音受浏览器播放权限限制。</p>
    </div>
  );
}

export function InfoDialog({ content, onClose, demo, ignored, onMove }: {
  content: "rules" | Session | null; onClose: () => void; demo: boolean;
  ignored: boolean; onMove: (id: string) => void;
}) {
  const { ref, visible } = useDialog(content);
  if (!visible) return null;
  const openUrl = !demo && visible !== "rules" ? openCodeSessionUrl(visible.id) : null;
  return (
    <dialog ref={ref} aria-labelledby="dialog-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="dialog-body">
        <button className="icon-btn close" onClick={onClose} aria-label="关闭"><X size={21} /></button>
        {visible === "rules" ? <Rules /> : <Details row={visible} />}
        <p className="note"><Info size={16} />{demo
          ? "当前为虚构示例，未读取本机会话。"
          : "依据本机 OpenCode 记录推算。输入轮次包括 Harness 自动加入的用户侧内容。"}</p>
        {visible !== "rules" && (
          <div className="detail-actions">
            <IgnoreButton row={visible} ignored={ignored} onMove={onMove} detail />
            {openUrl && (
              <a className="control primary open-session" href={openUrl}
                title="在 OpenCode 桌面端打开或切换到此会话">
                <ExternalLink size={16} aria-hidden />在 OpenCode 中打开
              </a>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
