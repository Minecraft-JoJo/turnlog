import {
  BookOpen, Boxes, Check, CircleAlert, CircleCheck, FlaskConical, Folder,
  GraduationCap, Info, Star, X,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { assess, formatFirstAt, limits, otherInputs, statusLabels, type Session, type Status } from "../lib/sessions";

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

export function StateLabel({ status }: { status: Status }) {
  const Icon = status === "pass" ? CircleCheck : CircleAlert;
  return <span className={`badge ${status}`}><Icon size={14} />{statusLabels[status]}</span>;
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

function Criterion({ name, count, limit, missing, caption, unit }: {
  name: string; count: number; limit: number; missing: number; caption: string; unit: "条" | "轮";
}) {
  return (
    <section className={`criterion ${missing ? "incomplete" : ""}`}>
      <h3>{name}<span>{count} / {limit}</span></h3>
      <progress value={Math.min(count, limit)} max={limit} aria-label={name} />
      <p>{caption}</p>
      <strong>{missing ? <><CircleAlert size={15} />还差 {missing} {unit}</> : <><Check size={15} />已达标</>}</strong>
    </section>
  );
}

function Details({ row }: { row: Session }) {
  const { status, total, missingUsers, missingTotal } = assess(row);
  return (
    <>
      <div className="detail-title"><h2 id="dialog-title">{row.title}</h2><StateLabel status={status} /></div>
      <div className="detail-meta"><Project name={row.project} /><span>更新 {row.day} {row.time}</span></div>
      <p>首次发送 <time dateTime={new Date(row.firstAt).toISOString()}>{formatFirstAt(row.firstAt)}</time></p>
      <p className="session-id">会话 ID <code>{row.id}</code></p>
      <Criterion name="输入消息" count={row.users} limit={limits.users} missing={missingUsers} unit="条"
        caption={`手动 ${row.manual} 条 + Shell ${row.shell} 条 + 其他 ${otherInputs(row)} 条`} />
      <Criterion name="AI 步骤 + 工具调用" count={total} limit={limits.total} missing={missingTotal} unit="轮"
        caption={`${row.answers} 个 AI 步骤（终答 ${row.finals}，工具步骤 ${row.answers - row.finals}）+ ${row.tools} 次工具调用 = ${total} 轮`} />
    </>
  );
}

function Rules() {
  return (
    <div className="rules">
      <h2 id="dialog-title">统计规则</h2>
      <p>按 OpenCode Harness 的消息角色在本机推算。同一会话须同时满足以下两个条件。达标率按当前筛选的全部会话计算。</p>
      <h3>输入消息 ≥ {limits.users} 条</h3>
      <p>计入手动提交、前台 Shell 消息、后台 Shell 回传，以及以用户角色加入的指令、子任务结果等。普通工具结果、系统时钟和期限提醒不增加输入条数。</p>
      <h3>AI 步骤 + 工具调用 ≥ {limits.total} 轮</h3>
      <p>一条终答或发起工具调用的 AI 消息算一步。同一步并行调用 3 个工具，记 1 个 AI 步骤和 3 次工具调用。工具按会话内的调用 ID 去重，计入完成和报错的调用。</p>
      <h3>日期与范围</h3>
      <p>只统计用户发送消息后有有效 AI 步骤的主会话。正常文字回答或有效工具步骤都算。开头报错后重新提交，从首个获得有效回复的请求开始计数和计时。</p>
      <p>按最后更新时间归到本地的今天或昨天。顶部统计和导出跟随当前筛选，折线从左到右显示最近 12 个会话的数值。</p>
      <h3>自动警告</h3>
      <p>开启后请保持页面打开。首次有效发送满 1、5、23 小时时，检查今天和昨天所有未达标会话，包含筛选外的会话。多项合并提醒，点「确定」确认当前档。浏览器休眠后只补最近一档。声音受浏览器播放权限限制。</p>
    </div>
  );
}

export function InfoDialog({ row, onClose, demo }: { row?: Session; onClose: () => void; demo: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} aria-labelledby="dialog-title" onClose={onClose}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="dialog-body">
        <button className="icon-btn close" onClick={() => dialog.current?.close()} aria-label="关闭"><X size={21} /></button>
        {row ? <Details row={row} /> : <Rules />}
        <p className="note"><Info size={16} />{demo
          ? "当前为虚构示例，未读取本机会话。"
          : "依据本机 OpenCode 记录推算。输入消息包括 Harness 自动加入的内容。"}</p>
      </div>
    </dialog>
  );
}
