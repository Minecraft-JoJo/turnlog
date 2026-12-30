import { DatabaseSync } from "node:sqlite";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, expect, it, vi } from "vitest";
import { localDatabase, readLocal } from "../server/local";
import { assess } from "../lib/sessions";

const scratch: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it.each(["\\\\share\\folder\\example.db", "//share/folder/example.db", "file:example.db", "https://invalid/example.db"])(
  "在打开数据库之前拒绝网络路径或 URI：%s", file => {
    vi.stubEnv("TURNLOG_DB", file);
    expect(() => localDatabase()).toThrow(/本机/);
  },
);

it("数据目录同样只允许本机路径", () => {
  vi.stubEnv("TURNLOG_DB", "");
  vi.stubEnv("XDG_DATA_HOME", "//share/folder");
  expect(() => localDatabase()).toThrow(/本机/);
});

const now = new Date(2026, 11, 30, 16);
const today = new Date(2026, 11, 30, 10, 5).getTime();
const firstAt = new Date(2026, 11, 29, 23, 45, 9).getTime();
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "turnlog-"));
  scratch.push(dir);
  const path = join(dir, "example.db");
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE session_v2 (id TEXT PRIMARY KEY, title TEXT, directory TEXT, parent_id TEXT, time_updated INTEGER, time_busy INTEGER, time_idle INTEGER);
    CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, data TEXT, seq INTEGER, time_created INTEGER DEFAULT ${firstAt});
    CREATE TABLE session_part (session_id TEXT, message_id TEXT, type TEXT, call_id TEXT, data TEXT);
    INSERT INTO session_v2 VALUES
      ('cur','当天','D:\\demo\\App',null,${today},1,2),
      ('sub','子会话','D:\\demo','cur',${today},null,null),
      ('prev',null,'/work/Notes',null,${new Date(2026,11,29).getTime()},null,null),
      ('past','前天','/work',null,${new Date(2026,11,29).getTime()-1},null,null),
      ('next','未来','/work',null,${new Date(2026,11,31).getTime()},null,null);
    INSERT INTO session_message (id,session_id,type,data,seq) VALUES
      ('one','cur','user','{"text":"PRIVATE"}',1),
      ('notification','cur','synthetic','{"metadata":{"openai.persistent-reminder":{"clock":1}},"text":"PRIVATE"}',2),
      ('idle','cur','idle','{}',3),
      ('partial','cur','assistant','{"finish":"tool-calls"}',4),
      ('done','cur','assistant','{"finish":"stop"}',5),
      ('empty','cur','assistant','{"finish":"stop"}',6),
      ('error','cur','assistant','{"finish":"error","error":{}}',7),
      ('pending','cur','assistant','{}',8);
    INSERT INTO session_part VALUES
      ('cur','partial','text',null,'{}'),
      ('cur','done','text',null,'{"text":"PRIVATE"}'),
      ('cur','done','text',null,'{}'),
      ('cur','partial','tool','a','{"state":{"status":"completed"}}'),
      ('cur','partial','tool','a','{"state":{"status":"completed"}}'),
      ('cur','partial','tool','b','{"state":{"status":"error"}}'),
      ('cur','pending','tool','c','{"state":{"status":"running"}}');
  `);
  db.close();
  return path;
}

it("只返回两天主会话，排除时钟提醒；并行工具各算一次，同一条 AI 消息只算一步", async () => {
  const rows = await readLocal(fixture(), now);
  expect(rows).toEqual([
    { id: "cur", day: "2026-12-30", time: "10:05", firstAt, project: "App", title: "当天", running: false,
      users: 1, manual: 1, shell: 0, shellReturns: 0, answers: 2, finals: 1, tools: 2 },
  ]);
});

it("并发切日只增加目标自然日，包含零点、排除次日零点，不夹带中间日期", async () => {
  const file = fixture();
  const db = new DatabaseSync(file);
  const start = new Date(2024, 1, 29).getTime();
  const end = new Date(2024, 2, 1).getTime();
  db.exec(`
    INSERT INTO session_v2 VALUES
      ('before','前一日','/work',null,${start - 1},null,null),
      ('first','零点','/work',null,${start},null,null),
      ('last','日末','/work',null,${end - 1},null,null),
      ('after','次日','/work',null,${end},null,null);
    INSERT INTO session_message
      SELECT id||'-user',id,'user','{}',1,time_updated-500 FROM session_v2 WHERE id NOT IN ('cur','prev');
    INSERT INTO session_message
      SELECT id||'-reply',id,'assistant','{"finish":"stop"}',2,time_updated FROM session_v2 WHERE id NOT IN ('cur','prev');
    INSERT INTO session_part SELECT id,id||'-reply','text',null,'{}' FROM session_v2 WHERE id NOT IN ('cur','prev');
  `);
  db.close();
  const [historic, past, future, current] = await Promise.all([
    readLocal(file, now, "2024-02-29"), readLocal(file, now, "2026-12-28"),
    readLocal(file, now, "2026-12-31"), readLocal(file, now),
  ]);
  expect(historic.map(s => [s.id, s.day, s.time])).toEqual([
    ["cur", "2026-12-30", "10:05"], ["last", "2024-02-29", "23:59"], ["first", "2024-02-29", "00:00"],
  ]);
  expect(past.map(s => s.id)).toEqual(["cur", "past"]);
  expect(future.map(s => s.id)).toEqual(["next", "cur"]);
  expect(current.map(s => s.id)).toEqual(["cur"]);
});

it("有输入但全是失败、空答或未完成步骤时不统计；重试成功以重试发送时间起算", async () => {
  const file = fixture();
  const db = new DatabaseSync(file);
  db.exec(`UPDATE session_message SET data='{"finish":"error","error":{"status":403}}' WHERE id IN ('partial','done')`);
  db.close();
  expect(await readLocal(file, now)).toEqual([]);
  const retry = new DatabaseSync(file);
  retry.exec(`
    INSERT INTO session_message VALUES
      ('retry','cur','user','{}',9,${today - 3000}),
      ('run','cur','assistant','{"finish":"tool-calls"}',10,${today});
    INSERT INTO session_part VALUES ('cur','run','tool','fresh','{"state":{"status":"completed"}}');
  `);
  retry.close();
  const rows = await readLocal(file, now);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ firstAt: today - 3000, users: 1, manual: 1, answers: 1, tools: 1, finals: 0 });
});

it("只有系统上下文或无后续回复的输入，不构成有效会话", async () => {
  const file = fixture();
  const db = new DatabaseSync(file);
  db.exec(`DELETE FROM session_message WHERE type='user';
    INSERT INTO session_message VALUES ('late','cur','user','{}',12,${today})`);
  db.close();
  expect(await readLocal(file, now)).toEqual([]);
});

it("仅文字终答也有效，开头连续提交以最早发送时间为准", async () => {
  const file = fixture();
  const db = new DatabaseSync(file);
  db.exec(`DELETE FROM session_message WHERE id='partial';
    INSERT INTO session_message VALUES ('second','cur','user','{}',4,${today - 1000})`);
  db.close();
  const rows = await readLocal(file, now);
  expect(rows[0]).toMatchObject({ firstAt, manual: 2, answers: 1, finals: 1 });
});

it("一次手动提交后同步 Shell 只算工具，收到两条后台消息后输入变为三条", async () => {
  const file = fixture();
  const db = new DatabaseSync(file);
  db.exec(`
    INSERT INTO session_message (id,session_id,type,data,seq) VALUES ('parallel','cur','assistant','{"finish":"tool-calls"}',9);
    WITH RECURSIVE calls(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM calls WHERE n < 10)
    INSERT INTO session_part SELECT 'cur','parallel','tool',n,'{"name":"shell","state":{"status":"completed"}}' FROM calls;
  `);
  db.close();
  const [before] = await readLocal(file, now);
  expect(before.users).toBe(1);
  expect(assess(before)).toMatchObject({ status: "both", missingAnswers: 12 });

  const more = new DatabaseSync(file);
  more.exec(`
    INSERT INTO session_message (id,session_id,type,data,seq) VALUES
      ('one-job','cur','synthetic','{"metadata":{"source":"shell","state":"completed","shellID":"A"},"text":"PRIVATE"}',10),
      ('two-job','cur','synthetic','{"metadata":{"source":"shell","state":"error","shellID":"B"},"text":"PRIVATE"}',11);
  `);
  more.close();
  const [after] = await readLocal(file, now);
  expect(after).toMatchObject({ users: 3, manual: 1, shell: 2, shellReturns: 2, answers: 3, finals: 1, tools: 12 });
  expect(assess(after)).toMatchObject({ status: "ai", missingAnswers: 12 });
  expect(JSON.stringify(after)).not.toContain("PRIVATE");
});

it("按角色区分用户侧上下文、前台 Shell、后台启动和系统控制消息", async () => {
  const file = fixture();
  const db = new DatabaseSync(file);
  db.exec(`
    INSERT INTO session_message (id,session_id,type,data,seq) VALUES
      ('bg','cur','shell','{"metadata":{"background":true}}',9),
      ('fg','cur','shell','{"metadata":{"background":false}}',10),
      ('child','cur','synthetic','{"metadata":{"source":"subagent","state":"completed"}}',11),
      ('instructions','cur','synthetic','{"metadata":{"instruction":{"paths":[]}}}',12),
      ('notice','cur','synthetic','{"metadata":{"notice":"restart"}}',13),
      ('context','cur','synthetic','{"text":"PRIVATE"}',14),
      ('skill','cur','skill','{}',15),
      ('location','cur','location-switched','{}',16),
      ('clock','cur','synthetic','{"metadata":{"openai.persistent-reminder":{"budget":{}}}}',17),
      ('system','cur','system','{}',18),
      ('compaction','cur','compaction','{"status":"completed"}',19),
      ('switch','cur','model-switched','{}',20),
      ('aborted','cur','assistant','{"finish":"tool-calls","error":{"type":"aborted"}}',21),
      ('empty-step','cur','assistant','{"finish":"tool-calls"}',22),
      ('unfinished','cur','assistant','{}',23);
    INSERT INTO session_part VALUES ('cur','aborted','text',null,'{}'), ('cur','unfinished','text',null,'{}');
  `);
  db.close();
  const [row] = await readLocal(file, now);
  expect(row).toMatchObject({ users: 8, manual: 1, shell: 1, shellReturns: 0, answers: 2, finals: 1, tools: 2 });
});

it("前台 Shell 与后台回传按消息分别计数，不重复计后台启动、普通工具和系统提醒", async () => {
  const file = fixture();
  const db = new DatabaseSync(file);
  db.exec(`INSERT INTO session_message (id,session_id,type,data,seq) VALUES
    ('foreground','cur','shell','{}',9),
    ('launch','cur','shell','{"metadata":{"background":true}}',10),
    ('return','cur','synthetic','{"metadata":{"source":"shell"}}',11),
    ('return2','cur','synthetic','{"metadata":{"source":"shell"}}',12),
    ('else','cur','skill','{}',13),
    ('clock','cur','synthetic','{"metadata":{"source":"shell","openai.persistent-reminder":{}}}',14)`);
  db.close();
  const [row] = await readLocal(file, now);
  expect(row).toMatchObject({ users: 5, manual: 1, shell: 3, shellReturns: 2, tools: 2 });
});

it("同一会话收到真实提交后重新汇总，数据库缺失时不会创建文件", async () => {
  const file = fixture();
  expect((await readLocal(file, now))[0].users).toBe(1);
  const db = new DatabaseSync(file);
  db.exec(`INSERT INTO session_message VALUES ('more','cur','user','{}',9,${today})`);
  db.close();
  expect((await readLocal(file, now))[0].users).toBe(2);
  await expect(readLocal(file + ".missing", now)).rejects.toThrow();
  expect(existsSync(file + ".missing")).toBe(false);
});

it("没有新消息时也能从空闲切到在运行，识别完成的工具，再回到空闲", async () => {
  const file = fixture();
  expect((await readLocal(file, now))[0]).toMatchObject({ running: false, tools: 2 });
  const db = new DatabaseSync(file);
  try {
    db.exec(`UPDATE session_v2 SET time_busy=3 WHERE id='cur';
      UPDATE session_part SET data='{"state":{"status":"completed"}}' WHERE call_id='c'`);
    expect((await readLocal(file, now))[0]).toMatchObject({ running: true, tools: 3 });
    db.exec(`UPDATE session_v2 SET time_idle=3 WHERE id='cur'`);
    expect((await readLocal(file, now))[0]).toMatchObject({ running: false, tools: 3 });
    db.exec(`UPDATE session_v2 SET time_busy=NULL, time_idle=NULL WHERE id='cur'`);
    expect((await readLocal(file, now))[0].running).toBe(false);
  } finally {
    db.close();
  }
});

function checkLocal(file: string) {
  return spawnSync(process.execPath, ["--experimental-strip-types", "server/check-local.mts"], {
    encoding: "utf8", env: { ...process.env, TURNLOG_DB: file }, timeout: 10_000,
  });
}

it("终端仅输出两天汇总：2 轮 AI 加 13 次工具未达标，15 轮 AI 无工具达标", () => {
  const file = fixture();
  const db = new DatabaseSync(file);
  const current = new Date();
  const yesterday = new Date(current.getFullYear(), current.getMonth(), current.getDate() - 1, 12);
  db.exec(`
    DELETE FROM session_v2 WHERE id NOT IN ('cur','prev','sub');
    UPDATE session_v2 SET time_updated = ${current.getTime()}, title = 'PRIVATE_TITLE';
    UPDATE session_v2 SET time_updated = ${yesterday.getTime()} WHERE id = 'prev';
    INSERT INTO session_message (id,session_id,type,data,seq) VALUES ('more','cur','synthetic','{"metadata":{"source":"shell"}}',9);
    WITH RECURSIVE calls(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM calls WHERE n < 11)
    INSERT INTO session_part SELECT 'cur','partial','tool',n,'{"state":{"status":"completed"}}' FROM calls;
    INSERT INTO session_message VALUES
      ('prev-1','prev','user','{}',1,${yesterday.getTime()}),
      ('prev-2','prev','user','{}',2,${yesterday.getTime()});
    WITH RECURSIVE replies(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM replies WHERE n < 15)
    INSERT INTO session_message SELECT 'reply-' || n,'prev','assistant','{"finish":"stop"}',2+n,${yesterday.getTime()} FROM replies;
    INSERT INTO session_part SELECT 'prev',id,'text',null,'{}' FROM session_message WHERE session_id='prev' AND type='assistant';
  `);
  db.close();
  const before = readFileSync(file);
  const { status, stdout, stderr } = checkLocal(file);
  expect(status).toBe(0);
  expect(readFileSync(file).equals(before)).toBe(true);
  expect(stdout).toMatch(/今天.*1 个会话.*达标 0.*0%.*输入轮次 2.*用户轮次 1.*Shell 输出 1.*前台 0.*后台回传 1.*其他输入 0.*AI 轮次 2.*终答 1.*工具 13/);
  expect(stdout).toMatch(/昨天.*1 个会话.*达标 1.*100%.*输入轮次 2.*AI 轮次 15.*终答 15.*工具 0/);
  expect(stdout + stderr).not.toMatch(/PRIVATE|cur|prev|App|Notes|example\.db/);
});

it("直接检测空库时达标率显示为破折号，不将空数据当作未达标", () => {
  const file = fixture();
  const db = new DatabaseSync(file);
  db.exec("DELETE FROM session_v2");
  db.close();
  const { status, stdout } = checkLocal(file);
  expect(status).toBe(0);
  expect(stdout.match(/0 个会话，达标 0（—）/g)).toHaveLength(2);
  expect(stdout).not.toContain("%");
});

it("直接检测读库失败时退出码非零，错误不带路径，原库不存在时不创建", () => {
  const file = fixture() + ".missing";
  const { status, stdout, stderr } = checkLocal(file);
  expect(status).toBe(1);
  expect(stderr).toContain("无法读取本机会话");
  expect(stdout).toBe("");
  expect(stderr).not.toContain(file);
  expect(existsSync(file)).toBe(false);
});
