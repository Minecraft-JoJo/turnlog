import { join } from "node:path";
import { homedir } from "node:os";
import { dateKey, localDate, type HarnessCounts, type Session } from "../lib/sessions.ts";

type Cached = { totals: HarnessCounts & { firstAt: number }; stamp: string | null };
type Entry = Pick<Session, "id" | "title" | "project" | "running"> & Cached & { updated: number };

let cache: { file: string; today: string; entries: Map<string, Cached> } | undefined;
let pending: { file: string; today: string; day: string; request: Promise<Session[]> } | undefined;

function localPath(file: string) {
  // Check before join() can normalize away a network prefix. Allow Windows drive letters.
  if (/^[\\/]{2}|^[a-z][a-z\d+.-]+:/i.test(file)) {
    throw new Error("数据库必须使用本机文件路径");
  }
  return file;
}

export function localDatabase() {
  if (process.env.TURNLOG_DB) return localPath(process.env.TURNLOG_DB);
  const home = process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  return join(localPath(home), "opencode", "opencode.db");
}

function midnight(date: Date, offset: number) {
  const local = new Date(date);
  local.setDate(local.getDate() + offset);
  return local.setHours(0, 0, 0, 0);
}

export function readLocal(file = localDatabase(), now = new Date(), day = dateKey(now)): Promise<Session[]> {
  localPath(file);
  const today = dateKey(now);
  if (pending?.file === file && pending.today === today && pending.day === day) return pending.request;
  const previous = cache?.file === file && cache.today === today ? cache.entries : new Map();
  const selected = localDate(day);
  // Read only the alert window and the selected day, even if they are years apart.
  const bounds = [midnight(now, -1), midnight(now, 1), midnight(selected, 0), midnight(selected, 1)];
  const request = new Promise<Session[]>((resolve, reject) => {
    // Resolve Worker at runtime: Turbopack's hot-reloaded worker wrapper references an absent __dirname.
    const { Worker } = process.getBuiltinModule("node:worker_threads");
    const worker = new Worker(join(process.cwd(), "server", "reader.mjs"), {
      workerData: { file, previous, bounds },
    });
    const timer = setTimeout(() => {
      void worker.terminate();
      reject(new Error("读取本地会话超时"));
    }, 45_000);
    worker.once("error", reject);
    worker.once("exit", () => {
      clearTimeout(timer);
      reject(new Error("本地读取进程已退出"));
    });
    worker.once("message", (entries: Entry[]) => {
      clearTimeout(timer);
      cache = { file, today, entries: new Map(entries.map(({ id, totals, stamp }) => [id, { totals, stamp }])) };
      resolve(entries.map(({ id, project, title, running, updated, totals }) => {
        const date = new Date(updated);
        return { id, project, title, running, day: dateKey(date), time: date.toTimeString().slice(0, 5), ...totals };
      }));
    });
  }).finally(() => { if (pending?.request === request) pending = undefined; });
  pending = { file, today, day, request };
  return request;
}
