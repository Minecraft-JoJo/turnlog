import { assess, type Session } from "./sessions";

const milestones = [1, 5, 23] as const;
const hour = 3_600_000;
export type Alert = { row: Session; stage: typeof milestones[number] };
export type Confirmations = Record<string, number>;

// After sleep, only the latest elapsed milestone matters for each session.
export function dueAlerts(rows: Session[], now: number, confirmed: Confirmations): Alert[] {
  const alerts: Alert[] = [];
  for (const row of rows) {
    if (!row.answers || assess(row).status === "pass") continue;
    const stage = milestones.findLast(h => now >= row.firstAt + h * hour);
    if (stage && !(confirmed[row.id] >= stage)) alerts.push({ row, stage });
  }
  return alerts;
}

// Refresh at the next deadline even if the normal one-minute tick would be late.
export function refreshDelay(rows: Session[], now: number) {
  let delay = 60_000;
  for (const row of rows) {
    if (assess(row).status === "pass") continue;
    const next = milestones.find(h => row.firstAt + h * hour > now);
    if (next) delay = Math.min(delay, row.firstAt + next * hour - now);
  }
  return delay;
}
