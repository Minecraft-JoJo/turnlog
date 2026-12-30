import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as local from "../server/local";
import Page from "../app/page";

// Run the server component in process. Only the Next request context is synthetic.
const context = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => context.headers }));

let dir: string;
const renderPage = (demo?: string | string[], date?: string | string[]) =>
  Page({ searchParams: Promise.resolve({ demo, date }) });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "turnlog-page-"));
  vi.stubEnv("TURNLOG_DB", join(dir, "private-name.db"));
  vi.setSystemTime(new Date(2026, 11, 30, 14, 5));
  context.headers = new Headers({ host: "127.0.0.1:3176", "sec-fetch-site": "none" });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

it("首次运行尚无空闲时间，页面摘要仅增加运行标记，不传递忙闲时间戳和正文", async () => {
  const db = new DatabaseSync(local.localDatabase());
  db.exec(`
    CREATE TABLE session_v2(id TEXT, directory TEXT, title TEXT, parent_id TEXT, time_updated INTEGER, time_busy INTEGER, time_idle INTEGER);
    CREATE TABLE session_message(id TEXT,session_id TEXT,seq INTEGER,type TEXT,data TEXT,time_created INTEGER);
    CREATE TABLE session_part(message_id TEXT,session_id TEXT,type TEXT,data TEXT,call_id TEXT);
    INSERT INTO session_v2 VALUES ('example','/private/App','本地会话',null,${Date.now()},${Date.now()-1500},null);
    INSERT INTO session_message VALUES ('one','example',1,'user','{"text":"NEVER_EXPORT_CONTENT"}',${Date.now()-2000}),
      ('reply','example',2,'assistant','{"finish":"stop"}',${Date.now()});
    INSERT INTO session_part VALUES ('reply','example','text','{"text":"PRIVATE"}',null);
  `);
  db.close();
  const page = await renderPage();
  expect(page.props.snapshot).toEqual({
    today: "2026-12-30", day: "2026-12-30", updated: "14:05",
    sessions: [{ id: "example", project: "App", title: "本地会话", running: true, users: 1, manual: 1, shell: 0, shellReturns: 0,
      answers: 1, finals: 1, tools: 0, day: "2026-12-30", time: "14:05", firstAt: Date.now()-2000 }],
  });
});

it("同源刷新遇到缺失库时不返回错误路径，不自动改用示例", async () => {
  context.headers.set("sec-fetch-site", "same-origin");
  const page = await renderPage();
  expect(page.props.snapshot).toEqual({ today: "2026-12-30", day: "2026-12-30", sessions: null });
});

it.each([
  { date: "2024-02-29", expected: "2024-02-29" },
  { date: "2031-01-01", expected: "2031-01-01" },
  { date: "0099-01-01", expected: "0099-01-01" },
  { date: "2025-02-29", expected: "2026-12-30" },
  { date: "2024-2-9", expected: "2026-12-30" },
  { date: "0000-12-31", expected: "2026-12-30" },
  { date: ["2024-02-29", "2026-01-01"], expected: "2026-12-30" },
])("校验查询日期，读库失败也保留合法选择：$date", async ({ date, expected }) => {
  const page = await renderPage(undefined, date);
  expect(page.props.snapshot).toEqual({ today: "2026-12-30", day: expected, sessions: null });
});

it.each([
  { demo: "1" }, { demo: ["1", "1"] }, { demo: ["0", "1"] },
])("显式示例模式跳过真实库：%o", async ({ demo }) => {
  const read = vi.spyOn(local, "readLocal");
  const page = await renderPage(demo);
  expect(page.props.snapshot).toBe("demo");
  expect(read).not.toHaveBeenCalled();
});

const blocked: Record<string, string>[] = [
  { host: "untrusted.invalid" },
  { host: "localhost:3176", "sec-fetch-site": "cross-site" },
  { host: "127.0.0.1:3176", origin: "http://localhost:3176" },
  { host: "localhost:3176", "sec-fetch-site": "same-site" },
];
it.each(blocked)("非本机或非同源上下文不接触数据库：%o", async headers => {
  const read = vi.spyOn(local, "readLocal");
  context.headers = new Headers(headers);
  await expect(renderPage()).rejects.toThrow(/404/);
  expect(read).not.toHaveBeenCalled();
});
