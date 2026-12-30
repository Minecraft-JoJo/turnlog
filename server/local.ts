import { join } from "node:path";
import { homedir } from "node:os";
import { dateKey, type HarnessCounts, type Session } from "../lib/sessions.ts";

type Cached = { totals: HarnessCounts & { firstAt: number }; stamp: string | null };
type Entry = Pick<Session, "id" | "title" | "project" | "running"> & Cached & { updated: number };

let cache: { file: string; day: string; entries: Map<string, Cached> } | undefined;
let pending: { file: string; day: string; request: Promise<Session[]> } | undefined;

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

export function readLocal(file = localDatabase(), now = new Date()): Promise<Session[]> {
  localPath(file);
  const day = dateKey(now);
  if (pending?.file === file && pending.day === day) return pending.request;
  const previous = cache?.file === file && cache.day === day ? cache.entries : new Map();
  const midnight = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset).getTime();
  const request = new Promise<Session[]>((resolve, reject) => {
    // Resolve Worker at runtime: Turbopack's hot-reloaded worker wrapper references an absent __dirname.
    const { Worker } = process.getBuiltinModule("node:worker_threads");
    const worker = new Worker(join(process.cwd(), "server", "reader.mjs"), {
      workerData: { file, previous, start: midnight(-1), end: midnight(1) },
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
      cache = { file, day, entries: new Map(entries.map(({ id, totals, stamp }) => [id, { totals, stamp }])) };
      resolve(entries.map(({ id, project, title, running, updated, totals }) => {
        const date = new Date(updated);
        return { id, project, title, running, day: dateKey(date), time: date.toTimeString().slice(0, 5), ...totals };
      }));
    });
  }).finally(() => { if (pending?.request === request) pending = undefined; });
  pending = { file, day, request };
  return request;
}
