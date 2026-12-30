import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from "lucide-react";
import { activityTotal, assess, formatFirstAt, limits, otherInputs, summarize, type HarnessCounts, type Session, type SortKey } from "../lib/sessions";
import { CopyTitle } from "./CopyTitle";
import { IgnoreButton, Project, StarButton, StateLabel } from "./SessionInfo";

const columns = [
  ["users", "输入轮次"], ["answers", "AI 轮次"], ["tools", "工具调用"], ["total", "AI + 工具"],
] as const;

function InputCell({ counts, short = false }: { counts: HarnessCounts; short?: boolean }) {
  const other = otherInputs(counts);
  return (
    <td className="input-cell">
      <span className={short ? "short" : ""}><span className="mobile-label">输入轮次</span>{counts.users}</span>
      <span className="input-sources" title={`用户轮次 ${counts.manual} · 前台 Shell ${counts.shell - counts.shellReturns} · 后台回传 ${counts.shellReturns} · 其他输入 ${other}`}>
        <span>用户 {counts.manual}</span><span>Shell {counts.shell}</span>{other > 0 && <span>其他 {other}</span>}
      </span>
    </td>
  );
}

type TableProps = {
  rows: Session[];
  sort: SortKey;
  direction: "asc" | "desc";
  onSort: (column: SortKey) => void;
  onOpen: (row: Session) => void;
  ignored: boolean;
  onMove: (id: string) => void;
  stars: ReadonlySet<string>;
  onStar: (id: string) => void;
};

export function SessionTable({ rows, sort, direction, onSort, onOpen, stars, onStar, ignored, onMove }: TableProps) {
  function header(key: SortKey, title: string) {
    const current = sort === key;
    const Icon = !current ? ArrowUpDown : direction === "asc" ? ArrowUp : ArrowDown;
    return (
      <th key={key} scope="col" className={`col-${key}`}
        aria-sort={current ? (direction === "asc" ? "ascending" : "descending") : undefined}>
        <button onClick={() => onSort(key)} aria-label={`按${title}排序`}>{title}<Icon size={13} /></button>
      </th>
    );
  }

  return (
    <table className="sessions" aria-label="会话列表">
      <thead>
        <tr>
          <th scope="col" className="col-title">会话标题 / ID</th>
          <th scope="col" className="col-project">所属项目</th>
          {columns.map(([key, title]) => header(key, title))}
          <th scope="col" className="col-status">达标状态</th>
          {header("firstAt", "首次发送")}
          {header("time", "更新时间")}
          <th scope="col" className="col-action">{ignored ? "恢复" : "忽略"}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(row => {
          const { status, missingUsers, missingAnswers } = assess(row);
          return (
            <tr key={row.id} onClick={event => {
              if ((event.target as Element).closest("button, code")) return;
              event.currentTarget.querySelector<HTMLButtonElement>(".session-title")?.focus();
              onOpen(row);
            }}>
              <td className="col-title">
                <div className="row-title">
                  <StarButton row={row} starred={stars.has(row.id)} toggle={() => onStar(row.id)} />
                  <div className="session-identity">
                    <div className="title-line">
                      <button className="session-title" title={row.title} aria-label={`查看会话：${row.title}`}
                        onClick={() => onOpen(row)}>{row.title}</button>
                      <CopyTitle title={row.title} />
                    </div>
                    <code title="选中会话 ID">{row.id}</code>
                  </div>
                </div>
              </td>
              <td className="col-project"><Project name={row.project} /></td>
              <InputCell counts={row} short={missingUsers > 0} />
              <td className="col-answers">
                <span className="mobile-label">AI 轮次</span>
                <span className={`answer-progress ${missingAnswers ? "short" : ""}`}>
                  <b>{row.answers}</b>
                  <span className="track" title={`${row.answers} / ${limits.answers} 轮`}>
                    <span style={{ width: `${Math.min(100, row.answers / limits.answers * 100)}%` }} />
                  </span>
                </span>
              </td>
              <td><span className="mobile-label">工具调用</span>{row.tools}</td>
              <td title="仅供参考，不参与达标判定"><span className="mobile-label">AI + 工具</span>{activityTotal(row)}</td>
              <td className="col-status"><StateLabel status={status} running={row.running} /></td>
              <td className="col-firstAt">
                <span className="mobile-label">首次发送</span>
                <time dateTime={new Date(row.firstAt).toISOString()}>{formatFirstAt(row.firstAt)}</time>
              </td>
              <td className="col-time"><span className="mobile-label">更新</span><time dateTime={`${row.day}T${row.time}`}>{row.time}</time></td>
              <td className="col-action"><IgnoreButton row={row} ignored={ignored} onMove={onMove} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function ProjectTable({ rows, onSelect }: {
  rows: Session[]; onSelect: (name: string) => void;
}) {
  const groups = new Map<string, Session[]>();
  rows.forEach(row => {
    const existing = groups.get(row.project);
    if (existing) existing.push(row);
    else groups.set(row.project, [row]);
  });
  return (
    <table className="projects" aria-label="项目统计列表">
      <thead>
        <tr>
          <th scope="col">项目名称</th><th scope="col">会话数</th><th scope="col">已达标</th>
          <th scope="col">本地达标率</th><th scope="col">输入轮次</th><th scope="col">AI 轮次</th>
          <th scope="col">工具调用</th><th scope="col"><span className="sr-only">会话</span></th>
        </tr>
      </thead>
      <tbody>
        {[...groups].map(([name, group]) => {
          const stats = summarize(group);
          const { rate } = stats;
          return (
            <tr key={name} onClick={() => onSelect(name)}>
              <td>
                <button aria-label={`查看 ${name} 的会话`}><Project name={name} /></button>
              </td>
              <td><span className="mobile-label">会话数</span>{stats.count}</td>
              <td><span className="mobile-label">已达标</span>{stats.passed}</td>
              <td><span className="mobile-label">达标率</span><b>{rate === null ? "—" : `${rate}%`}</b></td>
              <InputCell counts={stats} />
              <td><span className="mobile-label">AI 轮次</span>{stats.answers}</td>
              <td><span className="mobile-label">工具调用</span>{stats.tools}</td>
              <td className="project-link">查看会话 <ChevronRight size={15} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
