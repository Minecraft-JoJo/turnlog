import { Bell, TriangleAlert, VolumeX } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { dueAlerts, type Alert, type Confirmations } from "../lib/alerts";
import { assess, dialogSession, formatFirstAt, type Session } from "../lib/sessions";
import { CopyTitle } from "./CopyTitle";
import { RunningLabel } from "./SessionInfo";
import { useDialog } from "./useDialog";

const enabledKey = "turnlog:local:alerts:enabled";
const confirmedKey = "turnlog:local:alerts:confirmed";

function read(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function save(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* In-memory state still works. */ }
}

function readConfirmations(): Confirmations {
  try {
    const value = JSON.parse(read(confirmedKey) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

function beep(audio: AudioContext) {
  const tone = audio.createOscillator();
  const gain = audio.createGain();
  const t = audio.currentTime;
  tone.frequency.value = 880;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.16, t + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
  tone.connect(gain);
  gain.connect(audio.destination);
  tone.start(t);
  tone.stop(t + 0.7);
}

function WarningPanel({ alerts: current, muted, onConfirm }: {
  alerts: Alert[]; muted: boolean; onConfirm: () => void;
}) {
  const { ref, visible: alerts } = useDialog(current.length ? current : null);
  if (!alerts) return null;
  return (
    <dialog className="warning-panel" ref={ref} role="alertdialog" aria-modal="true"
      aria-labelledby="warning-title" aria-describedby="warning-note" onCancel={event => event.preventDefault()}>
      <div className="warning-header">
        <TriangleAlert size={30} aria-hidden />
        <div>
          <h2 id="warning-title">有 {alerts.length} 个会话到时未达标</h2>
          <p id="warning-note">请核对以下会话，点击「确定」确认本次提醒。</p>
        </div>
      </div>
      <ul tabIndex={0} aria-label="到时未达标的会话" aria-live="polite">
        {alerts.map(({ row, stage }) => {
          const { missingUsers, missingAnswers } = assess(row);
          return (
            <li key={row.id}>
              <div>
                <span className="title-line"><strong>{row.title}</strong><CopyTitle title={row.title} /></span>
                <b>第 {stage} 小时</b>
              </div>
              <p>{row.running && <><RunningLabel /> · </>}{row.project} · 首次发送 {formatFirstAt(row.firstAt)}</p>
              <code>{row.id}</code>
              <p className="warning-gap">{!missingUsers && !missingAnswers ? "现已达标" : [
                missingUsers && `输入轮次还差 ${missingUsers} 轮`,
                missingAnswers && `AI 轮次还差 ${missingAnswers} 轮`,
              ].filter(Boolean).join("，")}</p>
            </li>
          );
        })}
      </ul>
      <div className="warning-actions">
        {muted && <span><VolumeX size={17} />声音未播放，请允许本页播放声音。</span>}
        <button onClick={onConfirm}>确定</button>
      </div>
    </dialog>
  );
}

export function useSessionAlerts(displayed: Session[] | null, localError: boolean, ignored: ReadonlySet<string>) {
  // A retained snapshot may update an open warning, but cannot raise a new one.
  const sessions = localError ? null : displayed;
  const [enabled, setEnabled] = useState(() => read(enabledKey) !== "off");
  const [pending, setPending] = useState<Alert[]>([]);
  const [muted, setMuted] = useState(false);
  const [confirmed, setConfirmed] = useState(readConfirmations);
  const audio = useRef<AudioContext | null>(null);

  // Restoring in a different tab must honor stages already confirmed elsewhere.
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === confirmedKey || event.key === null) setConfirmed(readConfirmations());
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  // Ignoring dismisses only that row, without confirming its stage.
  const visible = pending.filter(({ row, stage }) => !ignored.has(row.id) && !(confirmed[row.id] >= stage));
  if (visible.length !== pending.length) setPending(visible);

  // Browsers require a user gesture to unlock sound. Re-arm on interaction after reload.
  function armSound() {
    try {
      const ctx = audio.current ??= new AudioContext();
      if (ctx.state === "suspended") void ctx.resume().catch(() => setMuted(true));
      setMuted(ctx.state !== "running");
      ctx.onstatechange = () => setMuted(ctx.state !== "running");
    } catch { setMuted(true); }
  }

  useEffect(() => {
    if (!enabled) return;
    const unlock = () => {
      if (audio.current?.state !== "running") armSound();
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      if (audio.current) {
        audio.current.onstatechange = null;
        void audio.current.close();
        audio.current = null;
      }
    };
  }, [enabled]);

  const check = useEffectEvent(() => {
    if (!enabled || !sessions) return;
    const due = dueAlerts(sessions, Date.now(), confirmed);
    const batch = new Map(pending.map(item => [item.row.id, item]));
    let added = false;
    for (const item of due) {
      if ((batch.get(item.row.id)?.stage ?? 0) < item.stage) added = true;
      batch.set(item.row.id, item);
    }
    if (!added) return;
    setPending([...batch.values()].sort((a, b) => a.row.firstAt - b.row.firstAt));
    try {
      const ctx = audio.current ??= new AudioContext();
      if (ctx.state === "running") beep(ctx);
      else setMuted(true);
    } catch { setMuted(true); }
  });

  // Date and list filters never narrow the set monitored for warnings.
  useEffect(() => {
    if (!enabled || !sessions) return;
    const timer = window.setTimeout(check, 0);
    return () => window.clearTimeout(timer);
  }, [enabled, sessions]);

  function toggle() {
    if (!enabled) armSound();
    setEnabled(!enabled);
    save(enabledKey, enabled ? "off" : "on");
  }

  function confirm() {
    const next = { ...confirmed };
    for (const { row, stage } of pending) next[row.id] = stage;
    if (sessions) {
      const live = new Set(sessions.map(row => row.id));
      for (const id of Object.keys(next)) if (!live.has(id) && !ignored.has(id)) delete next[id];
    }
    setConfirmed(next);
    save(confirmedKey, JSON.stringify(next));
    setPending([]);
  }

  const control = (
    <button className="alert-switch" role="switch" aria-checked={enabled} aria-label="自动警告"
      title={`自动警告已${enabled ? "开启" : "关闭"} · 首次发送后第 1、5、23 小时检查，请保持页面打开`}
      onClick={toggle}>
      {enabled && muted ? <VolumeX size={16} /> : <Bell size={16} />}
      <span><span>自动</span>警告</span><i aria-hidden />
    </button>
  );
  // Keep the warning open until confirmation, but show any progress made since it opened.
  const alerts = visible.map(({ row, stage }) => ({ row: dialogSession(row, displayed), stage }));
  return { enabled, control, panel: <WarningPanel alerts={alerts} muted={muted} onConfirm={confirm} /> };
}
