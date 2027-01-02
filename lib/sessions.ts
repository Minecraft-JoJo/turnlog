export interface HarnessCounts {
  users: number; // All user-role inputs, including manual and Shell messages.
  manual: number;
  shell: number;
  shellReturns: number; // Subset of shell: background results delivered as synthetic inputs.
  answers: number; // Completed assistant steps, including final answers.
  finals: number;
  tools: number;
}

export interface Session extends HarnessCounts {
  id: string;
  running: boolean; // Execution state at the last read, independent of the thresholds.
  firstAt: number; // Epoch milliseconds of the first user request with a valid AI step.
  day: string; // Local YYYY-MM-DD of the most recent activity.
  time: string; // Local HH:mm, zero-padded for sorting.
  project: string;
  title: string;
}

export const limits = { users: 2, answers: 15 } as const;
export const statusLabels = {
  pass: "已达标", user: "输入不足", ai: "AI 轮次不足", both: "两项不足",
};
export type Status = keyof typeof statusLabels;
export type Filter = "all" | "pass" | "failed";
export type SortKey = "time" | "firstAt" | "users" | "answers" | "tools" | "total";
export interface Selection {
  day: string;
  project?: string;
  query?: string;
  status?: Filter;
  sort?: SortKey;
  direction?: "asc" | "desc";
}

export function assess(row: Pick<Session, "users" | "answers">) {
  const missingUsers = Math.max(0, limits.users - row.users);
  const missingAnswers = Math.max(0, limits.answers - row.answers);
  const status: Status = missingUsers
    ? (missingAnswers ? "both" : "user")
    : (missingAnswers ? "ai" : "pass");
  return { status, missingUsers, missingAnswers };
}

// Retain the existing sortable column and CSV format independently of assessment.
export function activityTotal(row: Pick<Session, "answers" | "tools">) {
  return row.answers + row.tools;
}

export function otherInputs(row: Pick<HarnessCounts, "users" | "manual" | "shell">) {
  return row.users - row.manual - row.shell;
}

export function summarize(rows: readonly Session[]) {
  const count = rows.length;
  let passed = 0, users = 0, manual = 0, shell = 0, shellReturns = 0, answers = 0, finals = 0, tools = 0;
  for (const row of rows) {
    if (assess(row).status === "pass") passed++;
    users += row.users;
    manual += row.manual;
    shell += row.shell;
    shellReturns += row.shellReturns;
    answers += row.answers;
    finals += row.finals;
    tools += row.tools;
  }
  return {
    count, passed, rate: count ? Math.round(passed * 100 / count) : null,
    users, manual, shell, shellReturns, other: otherInputs({ users, manual, shell }), answers, finals, tools,
  };
}

export function dateKey(date: Date, offset = 0): string {
  const local = new Date(date);
  local.setHours(12, 0, 0, 0);
  local.setDate(local.getDate() + offset);
  return [local.getFullYear(), local.getMonth() + 1, local.getDate()]
    .map((n, i) => String(n).padStart(i === 0 ? 4 : 2, "0")).join("-");
}

// A bare ISO date parses as UTC. Keep calendar operations on the local civil day.
export function localDate(day: string) {
  return new Date(`${day}T12:00:00`);
}

export function isDay(value: unknown): value is string {
  return typeof value === "string" && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)
    && dateKey(localDate(value)) === value;
}

export function formatFirstAt(firstAt: number) {
  const date = new Date(firstAt);
  return `${dateKey(date)} ${date.toTimeString().slice(0, 8)}`;
}

// Open dialogs can outlive a snapshot. Keep their details, but never
// carry a running indicator forward after the session leaves the snapshot.
export function dialogSession(row: Session, sessions: readonly Session[] | null): Session {
  return sessions?.find(s => s.id === row.id) ?? { ...row, running: false };
}

// Match OpenCode Desktop's deep-link session ID rules (opencode://session/<id>).
export function openCodeSessionUrl(id: string): string | null {
  if (id.length > 256 || id.includes("..") || !/^ses[A-Za-z0-9._-]+$/.test(id)) return null;
  return `opencode://session/${id}`;
}

export function selectSessions(rows: readonly Session[], selection: Selection): Session[] {
  const { day, project, query = "", status = "all", sort = "time", direction = "desc" } = selection;
  const keyword = query.trim().toLowerCase();
  const filtered = rows.filter(row => {
    if (row.day !== day || (project && project !== row.project)) return false;
    if (keyword && ![row.project, row.title, row.id].some(field => field.toLowerCase().includes(keyword))) return false;
    return status === "all" || (assess(row).status === "pass") === (status === "pass");
  });
  return filtered.sort((a, b) => {
    const diff = sort === "time" ? a.time.localeCompare(b.time)
      : sort === "total" ? activityTotal(a) - activityTotal(b)
      : a[sort] - b[sort];
    return (direction === "desc" ? -diff : diff) || b.time.localeCompare(a.time);
  });
}

function csvCell(value: string | number) {
  const text = String(value);
  const safe = /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function toCsv(rows: readonly Session[], source: "local" | "demo" = "local") {
  const headers = ["日期", "更新时间", "项目", "会话标题", "输入轮次", "AI 轮次", "工具调用", "AI + 工具", "达标状态",
    "用户轮次", "Shell 输出次数", "其他输入", "终答"];
  if (source === "local") headers.push("会话 ID");
  headers.push("首次发送时间", "前台 Shell 消息", "后台 Shell 回传");
  const values = rows.map(s => {
    const { status } = assess(s);
    const line = [s.day, s.time, s.project, s.title, s.users, s.answers, s.tools, activityTotal(s), statusLabels[status],
      s.manual, s.shell, otherInputs(s), s.finals];
    if (source === "local") line.push(s.id);
    line.push(formatFirstAt(s.firstAt), s.shell - s.shellReturns, s.shellReturns);
    return line;
  });
  return "\uFEFF" + [headers, ...values].map(line => line.map(csvCell).join(",")).join("\r\n");
}
