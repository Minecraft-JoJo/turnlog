import { test, expect } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const file = resolve("test-results/sessions.db");
test.beforeEach(() => {
  mkdirSync("test-results", { recursive: true });
  rmSync(file, { force: true });
});

function createFixture(firstAt = Date.now() - 300_000) {
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE session_v2(id TEXT, directory TEXT, title TEXT, parent_id TEXT, time_updated INTEGER, time_busy INTEGER, time_idle INTEGER);
    CREATE TABLE session_message(id TEXT,session_id TEXT,seq INTEGER,type TEXT,data TEXT,time_created INTEGER);
    CREATE TABLE session_part(message_id TEXT,session_id TEXT,type TEXT,data TEXT,call_id TEXT);
    INSERT INTO session_v2 VALUES ('demo-live','/example/App','本地会话夹具',null,${Date.now()},null,null);
    INSERT INTO session_message VALUES ('m1','demo-live',1,'user','{"text":"NEVER_EXPORT_CONTENT"}',${firstAt});
    INSERT INTO session_message VALUES ('m2','demo-live',2,'synthetic','{"metadata":{"openai.persistent-reminder":{"clock":1}}}',${firstAt});
    INSERT INTO session_message VALUES ('m3','demo-live',3,'assistant','{"finish":"tool-calls"}',${firstAt + 500});
    INSERT INTO session_part VALUES ('m3','demo-live','text','{}',null);
  `);
  db.close();
}

test("只使用本机 SQLite 的计数，刷新后重新判断", async ({ page }) => {
  createFixture();
  await page.goto("/");
  await expect(page.getByText("本地会话夹具")).toBeVisible();
  expect(await page.content()).not.toContain("NEVER_EXPORT_CONTENT");
  await expect(page.getByRole("button", { name: /登录|导入/ })).toHaveCount(0);
  await expect(page.locator(".users strong")).toHaveText("1");
  await expect(page.locator(".rate strong")).toHaveText("0%");
  await expect(page.locator(".col-status .badge")).toHaveText("两项不足");
  const db = new DatabaseSync(file);
  db.exec(`
    INSERT INTO session_message VALUES ('m4','demo-live',4,'synthetic','{"metadata":{"source":"shell","state":"completed"}}',${Date.now()});
    WITH RECURSIVE calls(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM calls WHERE n < 14)
    INSERT INTO session_part SELECT 'm3','demo-live','tool','{"state":{"status":"completed"}}',n FROM calls;
  `);
  db.close();
  await page.getByRole("button", { name: "刷新数据" }).click();
  await expect(page.locator(".tools strong")).toHaveText("14");
  await expect(page.locator(".rate strong")).toHaveText("0%");
  await expect(page.locator(".col-status .badge")).toHaveText("AI 轮次不足");
  await expect(page.locator(".users strong")).toHaveText("2");
  await expect(page.locator(".answers strong")).toHaveText("1");
  await expect(page.locator(".users .metric-note")).toContainText("用户轮次 1");
  await expect(page.locator(".users .metric-note")).toContainText("Shell 输出 1");

  const more = new DatabaseSync(file);
  more.exec(`
    WITH RECURSIVE steps(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM steps WHERE n < 14)
    INSERT INTO session_message SELECT 'step-' || n,'demo-live',4+n,'assistant','{"finish":"stop"}',${Date.now()} FROM steps;
    INSERT INTO session_part SELECT id,session_id,'text','{}',null FROM session_message WHERE seq>4;
  `);
  more.close();
  await page.getByRole("button", { name: "刷新数据" }).click();
  await expect(page.locator(".answers strong")).toHaveText("15");
  await expect(page.locator(".rate strong")).toHaveText("100%");
  await expect(page.locator(".col-status .badge")).toHaveText("已达标");
});

test("本机月历读取闰日记录，跨月、刷新和导出均跟随选择，近期警告独立", async ({ page }) => {
  createFixture();
  const db = new DatabaseSync(file);
  const leap = new Date(2024, 1, 29, 23, 59).getTime();
  db.exec(`
    INSERT INTO session_v2 VALUES ('historic','/example/Past','闰日会话',null,${leap},null,null);
    INSERT INTO session_message VALUES ('old1','historic',1,'user','{}',${leap - 5000});
    INSERT INTO session_message VALUES ('old2','historic',2,'assistant','{"finish":"stop"}',${leap});
    INSERT INTO session_part VALUES ('old2','historic','text','{}',null);
  `);
  db.close();
  await page.goto("/?date=2024-03-01");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(page.getByText("当天暂无会话")).toBeVisible();
  await button("前一天").click();
  await expect(page.getByText("闰日会话")).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByText("本地会话夹具")).toHaveCount(0);
  await button("星标：闰日会话").click();
  await button("项目统计").click();
  await button("后一天").click();
  await expect(page.getByText("当天暂无会话")).toBeVisible();
  await expect(page.getByRole("heading", { name: "项目统计" })).toBeVisible();
  await page.getByRole("button", { name: /选择日期/ }).click();
  await button("上个月").click();
  await button("2024年2月29日").click();
  await expect(button("查看 Past 的会话")).toBeVisible();
  await page.reload();
  await expect(button("取消星标：闰日会话")).toBeVisible();
  await button("刷新数据").click();
  await expect(button("刷新数据")).toBeEnabled();
  const download = page.waitForEvent("download");
  await button("导出 CSV").click();
  const result = await download;
  expect(result.suggestedFilename()).toContain("2024-02-29");
  const csv = Buffer.concat(await (await result.createReadStream()).toArray()).toString();
  expect(csv).toContain('"historic"');
  expect(csv).not.toContain('"demo-live"');
  await button("今天").click();
  await expect(page.getByText("本地会话夹具")).toBeVisible();
  await expect(page).toHaveURL("/");
});

test("连续点两次前一天跨月退两天，慢查询不会覆盖后一次选择", async ({ page }) => {
  createFixture();
  await page.goto("/?date=2024-03-01");
  const day = page.locator(".day time");
  await expect(day).toHaveAttribute("datetime", "2024-03-01");
  await page.getByRole("button", { name: "前一天" }).dblclick();
  await expect(day).toHaveAttribute("datetime", "2024-02-28");
  await expect(page).toHaveURL("/?date=2024-02-28");
  await page.getByRole("button", { name: "后一天" }).dblclick();
  await expect(day).toHaveAttribute("datetime", "2024-03-01");
});

test("库缺失时明确提示，恢复后可在窄屏查看本地详情", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  const readError = page.getByRole("main").getByRole("alert");
  await expect(readError).toContainText("无法读取本机会话");
  await expect(page.locator(".metrics")).toHaveCount(0);
  createFixture();
  await page.getByRole("button", { name: "刷新数据" }).click();
  await expect(readError).toHaveCount(0);
  await page.getByRole("button", { name: "查看会话：本地会话夹具" }).click();
  await expect(page.getByRole("dialog")).toContainText("会话 ID");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("大量工具调用时数值与图表仍保持间距", async ({ page }) => {
  createFixture();
  const db = new DatabaseSync(file);
  db.exec(`
    INSERT INTO session_v2 VALUES ('large','/example/App','工具计数',null,${Date.now()},null,null);
    INSERT INTO session_message VALUES ('large-user','large',1,'user','{}',${Date.now()-5000});
    INSERT INTO session_message VALUES ('large-reply','large',2,'assistant','{"finish":"tool-calls"}',${Date.now()-1000});
    WITH RECURSIVE calls(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM calls WHERE n < 23598)
    INSERT INTO session_part SELECT 'large-reply','large','tool','{"state":{"status":"completed"}}',n FROM calls;
  `);
  db.close();
  await page.goto("/");
  await expect(page.locator(".tools strong")).toHaveText("23598");
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1013, 801, 980, 1161, 1440, 375]) {
    await page.setViewportSize({ width, height: 830 });
    const gap = await page.locator(".tools").evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el.querySelector(".metric-value")!);
      return el.querySelector(".sparkline")!.getBoundingClientRect().left - range.getBoundingClientRect().right;
    });
    expect(gap, `${width}px`).toBeGreaterThan(5);
  }
});

test("多条超时共用一个警告，Esc 不关闭，对同一档的确认跨刷新保留", async ({ page }) => {
  const now = Date.now();
  createFixture(now - 3_601_000);
  const db = new DatabaseSync(file);
  db.exec(`
    INSERT INTO session_v2 VALUES ('other','/example/App','第二条会话',null,${now},null,null);
    INSERT INTO session_message VALUES ('second-user','other',1,'user','{}',${now-18_001_000});
    INSERT INTO session_message VALUES ('second-reply','other',2,'assistant','{"finish":"stop"}',${now-18_000_000});
    INSERT INTO session_part VALUES ('second-reply','other','text','{}',null);
  `);
  db.close();
  await page.goto("/");
  const panel = page.getByRole("alertdialog");
  await expect(panel).toHaveCount(1);
  await expect(panel.getByRole("listitem")).toHaveCount(2);
  await expect(panel).toContainText("第 1 小时");
  await expect(panel).toContainText("第 5 小时");
  await expect(panel.getByRole("button", { name: /^复制标题：/ })).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "确定" }).click();
  await page.reload();
  await expect(page.getByRole("switch")).toBeChecked();
  await expect(panel).toHaveCount(0);
  await page.getByRole("switch").click();
  await page.reload();
  await expect(page.getByRole("switch")).not.toBeChecked();
});

function createPageFixture(count: number) {
  createFixture();
  const db = new DatabaseSync(file);
  for (let i = 1; i < count; i++) {
    db.exec(`
      INSERT INTO session_v2 VALUES ('sample-${i}','/example/App','测试会话 ${i}',null,${Date.now()},null,null);
      INSERT INTO session_message VALUES ('input-${i}','sample-${i}',1,'user','{}',${Date.now()-5000});
      INSERT INTO session_message VALUES ('reply-${i}','sample-${i}',2,'assistant','{"finish":"stop"}',${Date.now()});
      INSERT INTO session_part VALUES ('reply-${i}','sample-${i}','text','{}',null);
    `);
  }
  db.close();
}

test("手机列表每页 25 条，底部翻页后回到表头，顶部可返回", async ({ page }) => {
  createPageFixture(29);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const titles = page.getByRole("button", { name: /^查看会话：/ });
  await expect(titles).toHaveCount(25);
  await page.getByRole("navigation", { name: "列表底部分页" }).getByRole("button", { name: "下一页" }).click();
  await expect(titles).toHaveCount(4);
  await expect(titles.first()).toBeInViewport();
  await page.getByRole("navigation", { name: "列表顶部分页" }).getByRole("button", { name: "上一页" }).click();
  await expect(titles).toHaveCount(25);
  await expect(titles.first()).toBeInViewport();
});

test("本机忽略最后一页的唯一会话后返回有效页，其他标签同步，原库不变", async ({ page, context }) => {
  createPageFixture(26);
  await page.goto("/");
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.getByText("共 26 个会话")).toBeVisible();
  await page.getByRole("navigation", { name: "列表顶部分页" }).getByRole("button", { name: "下一页" }).click();
  const last = page.getByRole("button", { name: /^忽略：/ });
  await expect(last).toHaveCount(1);
  const title = await page.locator(".session-title").innerText();
  await last.click();
  await expect(page.locator(".session-title")).toHaveCount(25);
  await expect(page.getByRole("navigation", { name: /分页/ })).toHaveCount(0);
  await expect(page.locator(".session-title:focus")).toBeInViewport();
  await expect(other.getByText("共 25 个会话")).toBeVisible();
  await other.getByRole("button", { name: "已忽略", exact: true }).click();
  await expect(other.locator(".session-title")).toHaveText(title);
  await other.getByRole("button", { name: /^恢复：/ }).click();
  await expect(page.getByText("共 26 个会话")).toBeVisible();
  await expect(page.locator(".session-title")).toHaveCount(25);
  const original = new DatabaseSync(file, { readOnly: true });
  try {
    expect(original.prepare("SELECT count(*) AS count FROM session_v2").get()?.count).toBe(26);
  } finally { original.close(); }
});
