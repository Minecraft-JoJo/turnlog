import { describe, expect, it } from "vitest";
import {
  assess, dateKey, openCodeSessionUrl, selectSessions, summarize, toCsv, type Session,
} from "../lib/sessions";
import { demoSessions } from "../lib/demo";

const rows: Session[] = [
  { id: "a", running: true, firstAt: new Date(2026,11,31,8,3,5).getTime(), day: "2026-12-31", time: "09:00", project: "LumiMD", title: "导出 PDF", users: 2, manual: 1, shell: 1, shellReturns: 1, answers: 15, finals: 1, tools: 12 },
  { id: "b", running: true, firstAt: new Date(2026,11,31,14).getTime(), day: "2026-12-31", time: "15:20", project: "LumiMD", title: "修正 PDF 页码", users: 1, manual: 1, shell: 0, shellReturns: 0, answers: 3, finals: 1, tools: 24 },
  { id: "c", running: false, firstAt: new Date(2026,11,31,9).getTime(), day: "2026-12-31", time: "10:10", project: "Turnlog", title: "PDF 预览", users: 5, manual: 2, shell: 2, shellReturns: 1, answers: 4, finals: 2, tools: 10 },
  { id: "d", running: false, firstAt: new Date(2027,0,1,15).getTime(), day: "2027-01-01", time: "16:00", project: "LumiMD", title: "导出 PDF", users: 4, manual: 3, shell: 0, shellReturns: 0, answers: 7, finals: 3, tools: 18 },
];

describe("单会话初筛", () => {
  it.each([
    [2, 3, 12, "ai", 12],
    [1, 15, 0, "user", 0],
    [2, 14, 1, "ai", 1],
    [2, 14, 1000, "ai", 1],
    [1, 14, 30, "both", 1],
    [2, 15, 0, "pass", 0],
    [2, 16, 500, "pass", 0],
    [2, 0, 15, "ai", 15],
    [0, 0, 0, "both", 15],
  ] as const)("输入 %i，AI %i，工具 %i → %s", (users, answers, tools, status, missingAnswers) => {
    const row = { users, answers, tools };
    expect(assess(row)).toMatchObject({ status, missingAnswers });
  });

  it("先逐条判断再汇总，避免不同会话互相补足", () => {
    expect(summarize(rows.slice(0, 3))).toEqual({
      count: 3, passed: 1, rate: 33, users: 8, manual: 4, shell: 3, shellReturns: 2, other: 1, answers: 22, finals: 4, tools: 46,
    });
    expect(summarize([]).rate).toBeNull();
  });
});

describe("本地日期和筛选", () => {
  it("凌晨跨年，昨天仍是本地上一自然日", () => {
    const now = new Date(2027, 0, 1, 0, 5);
    expect(dateKey(now)).toBe("2027-01-01");
    expect(dateKey(now, -1)).toBe("2026-12-31");
    expect(dateKey(new Date(2024, 2, 1), -1)).toBe("2024-02-29");
  });

  it("示例按选中日生成，早期日期可重复打开且各日 ID 不重叠", () => {
    const historic = demoSessions("2024-02-29");
    expect([...new Set(historic.map(row => row.day))]).toEqual(["2024-02-29"]);
    expect(demoSessions("2024-02-29")).toEqual(historic);
    const combined = [...historic, ...demoSessions("2024-03-01")];
    expect(new Set(combined.map(s => s.id)).size).toBe(combined.length);
  });

  it("按日期、项目、状态、搜索词取交集，搜索忽略空格和大小写", () => {
    expect(selectSessions(rows, {
      day: "2026-12-31", project: "LumiMD", status: "failed", query: " pdf ",
    })).toEqual([rows[1]]);
    expect(selectSessions(rows, { day: "2026-12-31", query: "turnLOG" })).toEqual([rows[2]]);
    expect(selectSessions(rows, { day: "2026-12-31", status: "pass" })).toEqual([rows[0]]);
    expect(selectSessions(rows, { day: "2027-01-01", query: "不存在" })).toEqual([]);
  });

  it("按时间或参考合计排序，不改原数组", () => {
    expect(selectSessions(rows, { day: "2026-12-31" }).map(s => s.id)).toEqual(["b", "c", "a"]);
    expect(selectSessions(rows, {
      day: "2026-12-31", sort: "total", direction: "asc",
    }).map(s => s.id)).toEqual(["c", "b", "a"]);
    expect(rows.map(s => s.id)).toEqual(["a", "b", "c", "d"]);
  });
});

it("导出选定的会话，正确处理中文、引号、换行和表格公式前缀", () => {
  const csv = toCsv([{ ...rows[0], answers: 3, project: "  =1+2", title: '修复 "a,b"\n换行' }]);
  expect(csv.startsWith("\uFEFF")).toBe(true);
  expect(csv).toContain(`"'  =1+2"`);
  expect(csv).toContain('"修复 ""a,b""\n换行"');
  expect(csv).toContain('"2","3","12","15","AI 轮次不足"');
  expect(csv).not.toContain("页码");
});

it("本机 CSV 保留会话 ID 和本地判定，示例不导出 ID", () => {
  const local = toCsv([rows[0]], "local").split("\r\n");
  expect(local[0]).toContain('"会话 ID"');
  expect(local[0]).toContain('"首次发送时间"');
  expect(local[1]).toContain('"2026-12-31 08:03:05"');
  expect(local[0]).toContain('"输入轮次","AI 轮次","工具调用","AI + 工具","达标状态","用户轮次","Shell 输出次数","其他输入","终答"');
  expect(local[0]).toMatch(/"前台 Shell 消息","后台 Shell 回传"$/);
  expect(local[1]).toMatch(/"0","1"$/);
  expect(local[1]).toContain('"已达标","1","1","0","1","a"');
  expect(local[0]).not.toMatch(/平台|差异/);
  expect(local[1]).toContain('"a"');
  expect(local[1]).toContain('"2","15","12","27","已达标"');
  expect(toCsv([rows[0]], "demo")).not.toContain('"会话 ID"');
});

describe("OpenCode 会话深度链接", () => {
  it("仅对符合 OpenCode 桌面端校验规则的会话 ID 生成 opencode:// 链接", () => {
    expect(openCodeSessionUrl("ses_2cb9f1a0fffe")).toBe("opencode://session/ses_2cb9f1a0fffe");
    expect(openCodeSessionUrl("ses.abc-123_XYZ")).toBe("opencode://session/ses.abc-123_XYZ");
    expect(openCodeSessionUrl("ses" + "a".repeat(253))).toBe(`opencode://session/ses${"a".repeat(253)}`);
    for (const invalid of [
      "", "ses", "demo-2026-12-30-0", "cur", "ses_a..b", "ses_1/2", "ses_1?x=1", "ses_1#top", "ses_1 2",
      "ses" + "a".repeat(254),
    ]) {
      expect(openCodeSessionUrl(invalid), invalid).toBeNull();
    }
  });
});
