import { Bot, Check, CircleCheckBig, UserRound, Wrench } from "lucide-react";
import { useId } from "react";
import { summarize, type Session } from "../lib/sessions";

const metrics = [
  { key: "users", label: "输入轮次", unit: "轮", Icon: UserRound },
  { key: "answers", label: "AI 轮次", unit: "轮", Icon: Bot },
  { key: "tools", label: "工具调用", unit: "次", Icon: Wrench },
] as const;

function RateDial({ rate }: { rate: number | null }) {
  const ticks = 48;
  return (
    <svg className="dial" viewBox="0 0 100 100" aria-hidden="true">
      {Array.from({ length: ticks }, (_, i) => (
        <line key={i} x1="50" y1="5" x2="50" y2="16" stroke="currentColor"
          strokeWidth="3.2" strokeLinecap="round" transform={`rotate(${i * 360 / ticks} 50 50)`}
          opacity={i < Math.round(ticks * (rate ?? 0) / 100) ? 1 : 0.24} />
      ))}
      <circle cx="50" cy="50" r="23.5" fill="currentColor" opacity=".15" />
      {rate ? <Check x="35" y="35" size="30" strokeWidth={2.5} /> :
        <path d="M42 50h16" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />}
    </svg>
  );
}

function Sparkline({ values, label }: { values: number[]; label: string }) {
  const id = useId();
  if (values.length < 2) return null;
  const max = Math.max(1, ...values);
  const step = 112 / (values.length - 1);
  let path = "";
  values.forEach((v, i) => {
    const x = 2 + step * i;
    const y = 43 - 36 * v / max;
    // Both control points stay at their endpoint height: no invented peaks.
    const prevY = 43 - 36 * values[i - 1] / max;
    const middle = x - step / 2;
    path += i === 0 ? `M2,${y}` : ` C${middle},${prevY} ${middle},${y} ${x},${y}`;
  });
  const description = `${label}，按会话更新时间从早到晚：${values.join("、")}`;
  return (
    <svg className="sparkline" viewBox="0 0 116 50" aria-label={description} role="img">
      <title>{description}</title>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity=".23" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${path} V50 H2 Z`} fill={`url(#${id})`} />
      <path d={path} stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Metrics({ rows }: { rows: Session[] }) {
  const totals = summarize(rows);
  const { rate } = totals;
  const chronological = [...rows].sort((a, b) => a.time.localeCompare(b.time)).slice(-12);
  return (
    <section className="metrics" aria-label="当前筛选统计">
      <div className="metric rate">
        <div className="metric-label"><CircleCheckBig size={18} />本地达标率</div>
        <strong>{rate === null ? "—" : `${rate}%`}</strong>
        <div className="metric-note">{totals.count ? `${totals.passed} / ${totals.count} 个会话达标` : "暂无会话"}</div>
        <RateDial rate={rate} />
      </div>
      {metrics.map(({ key, label, unit, Icon }) => (
        <div className={`metric ${key}`} key={key}>
          <div className="metric-label"><span><Icon size={18} /></span>{label}</div>
          <div className="metric-line">
            <div className="metric-value"><strong>{totals[key]}</strong>{unit}</div>
            <Sparkline values={chronological.map(s => s[key])} label={label} />
          </div>
          <div className="metric-note">{!totals.count ? "暂无会话"
            : key === "users" ? <span className="input-summary">
              <span>用户轮次 {totals.manual}</span><span>Shell 输出 {totals.shell}</span><span>其他 {totals.other}</span>
            </span>
            : key === "answers" ? `终答 ${totals.finals} · 工具步骤 ${totals.answers - totals.finals}`
            : `平均 ${(totals[key] / totals.count).toFixed(1)} ${unit} / 会话`}</div>
        </div>
      ))}
    </section>
  );
}
