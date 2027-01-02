// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Dashboard } from "../components/Dashboard";
import type { Session } from "../lib/sessions";

const firstAt = new Date(2026, 11, 29, 22, 5, 7).getTime();
const sessions: Session[] = [
  { id: "cur", running: false, firstAt, day: "2026-12-30", time: "12:10", project: "Alpha", title: "导出报表", users: 2, manual: 1, shell: 1, shellReturns: 1, answers: 15, finals: 1, tools: 10 },
  { id: "late", running: false, firstAt, day: "2026-12-30", time: "16:15", project: "Beta", title: "修正页眉", users: 1, manual: 1, shell: 0, shellReturns: 0, answers: 18, finals: 1, tools: 19 },
  { id: "prev", running: false, firstAt: firstAt-36_000_000, day: "2026-12-29", time: "14:10", project: "Alpha", title: "清理样式", users: 3, manual: 1, shell: 1, shellReturns: 0, answers: 3, finals: 1, tools: 11 },
];

const defaults = {
  today: "2026-12-30", day: "2026-12-30", onDayChange: () => {}, onRefresh: () => {},
  ignored: new Set<string>(), onIgnoreChange: () => true,
};

function TestDashboard({ initialDay }: { initialDay: string }) {
  const [day, setDay] = useState(initialDay);
  return <Dashboard {...defaults} day={day} sessions={sessions} onDayChange={setDay} />;
}

function setup(initialDay = defaults.today) {
  const user = userEvent.setup();
  render(<TestDashboard initialDay={initialDay} />);
  return user;
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
  // jsdom does not implement the dialog top layer. Real focus/ESC are tested in Chromium.
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };
  }
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("本地概览、规则和项目只有本机判定，无需登录或额外请求", async () => {
  const user = setup();
  expect(document.body.textContent).not.toMatch(/登录|平台|导入|未同步/);
  expect(document.querySelector('input[type="file"]')).toBeNull();
  expect(screen.getByText("本地达标率")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "统计规则" }));
  const dialog = screen.getByRole("dialog");
  expect(dialog.textContent).toContain("输入轮次 ≥ 2 轮");
  expect(dialog.textContent).toContain("AI 轮次 ≥ 15 轮");
  expect(dialog.textContent).not.toContain("AI 轮次 + 工具调用");
  expect(dialog.textContent).toContain("Shell");
  expect(dialog.textContent).toContain("Harness");
  expect(dialog.textContent).not.toMatch(/平台|导入/);
  await user.click(within(dialog).getByRole("button", { name: "关闭" }));
  await user.click(screen.getByRole("button", { name: "项目统计" }));
  const projects = screen.getByRole("table", { name: "项目统计列表" });
  expect(projects.textContent).toContain("100%");
  expect(projects.textContent).toMatch(/输入轮次.*AI 轮次/);
  expect(within(projects).getByRole("row", { name: /Alpha/ }).textContent).toMatch(/用户 1.*Shell 1/);
  expect(projects.textContent).not.toMatch(/平台|未同步/);
  expect(fetch).not.toHaveBeenCalled();
});

it("无偏好时默认深色，手动选浅色后再次进入仍为浅色", async () => {
  const user = setup();
  await user.click(screen.getByRole("button", { name: "切换到浅色模式" }));
  cleanup();
  setup();
  expect(screen.getByRole("button", { name: "切换到深色模式" })).toBeTruthy();
});

it("本地存储不可用也默认深色", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("unavailable"); });
  setup();
  expect(document.querySelector(".dashboard")?.getAttribute("data-theme")).toBe("dark");
});

it("只显示选中那天的记录和统计", async () => {
  const user = setup();
  expect(screen.getByText("导出报表")).toBeTruthy();
  expect(screen.getByText("50%")).toBeTruthy();
  expect(screen.queryByText("清理样式")).toBeNull();
  await user.click(screen.getByRole("button", { name: "前一天" }));
  expect(screen.getByText("清理样式")).toBeTruthy();
  expect(screen.getByText("0%")).toBeTruthy();
  expect(screen.queryByText("导出报表")).toBeNull();
});

it("前后以所选日为准，跨年可进未来，回到今天恢复列表并清空筛选", async () => {
  const user = setup();
  const click = (name: string) => user.click(screen.getByRole("button", { name }));
  await click("后一天");
  await click("后一天");
  expect(screen.getByText(/2027年1月1日/)).toBeTruthy();
  expect(screen.getByText("当天暂无会话")).toBeTruthy();
  expect((screen.getByRole("button", { name: "导出 CSV" }) as HTMLButtonElement).disabled).toBe(true);
  await click("前一天");
  expect(screen.getByText(/2026年12月31日/)).toBeTruthy();
  await user.type(screen.getByRole("searchbox"), "zzz");
  await click("今天");
  expect(screen.getByText("导出报表")).toBeTruthy();
  expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
  expect(screen.getByRole("button", { name: "今天" }).getAttribute("aria-pressed")).toBe("true");
});

it("月历翻年、翻月不改列表，选择闰日后可逐日跨月", async () => {
  const user = setup("2025-03-31");
  const open = screen.getByRole("button", { name: /选择日期/ });
  await user.click(open);
  const calendar = within(screen.getByRole("dialog", { name: "选择日期" }));
  await user.click(calendar.getByRole("button", { name: "上一年" }));
  await user.click(calendar.getByRole("button", { name: "上个月" }));
  expect(open.textContent).toContain("2025年3月31日");
  const leap = calendar.getByRole("button", { name: "2024年2月29日" });
  await user.click(leap);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(open.querySelector("time")?.dateTime).toBe("2024-02-29");
  expect(document.activeElement).toBe(open);
  await user.click(screen.getByRole("button", { name: "后一天" }));
  expect(open.querySelector("time")?.dateTime).toBe("2024-03-01");
  await user.click(screen.getByRole("button", { name: "前一天" }));
  expect(open.querySelector("time")?.dateTime).toBe("2024-02-29");
});

it("月历可用方向键跨月，Esc 或点击外部取消，回车选日并保留视图", async () => {
  const user = setup();
  await user.click(screen.getByRole("button", { name: "项目统计" }));
  const open = screen.getByRole("button", { name: /选择日期/ });
  await user.click(open);
  const active = () => document.activeElement?.getAttribute("aria-label");
  expect(active()).toBe("2026年12月30日");
  expect(document.activeElement?.getAttribute("aria-current")).toBe("date");
  await user.keyboard("{ArrowRight}{ArrowRight}");
  expect(active()).toBe("2027年1月1日");
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(open);
  expect(open.querySelector("time")?.dateTime).toBe(defaults.today);
  await user.click(open);
  await user.click(screen.getByRole("heading", { name: "项目统计" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.click(open);
  await user.keyboard("{ArrowLeft}{Enter}");
  expect(open.querySelector("time")?.dateTime).toBe("2026-12-29");
  expect(screen.getByRole("table", { name: "项目统计列表" }).textContent).not.toContain("Beta");
});

it("运行标记与达标状态并列，筛选和星标保留标记，空闲时列表与打开的详情同步移除", async () => {
  const user = userEvent.setup();
  const running = sessions.map(row => ({ ...row, running: true }));
  const app = render(<Dashboard {...defaults} sessions={running} />);
  expect(screen.getByText("50%")).toBeTruthy();
  expect(screen.getAllByText("在运行")).toHaveLength(2);
  await user.click(screen.getByRole("button", { name: /^已达标/ }));
  const passed = within(screen.getByRole("row", { name: /导出报表/ }));
  expect(passed.getByText("已达标")).toBeTruthy();
  expect(passed.getByText("在运行")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: /^未达标/ }));
  const failed = within(screen.getByRole("row", { name: /修正页眉/ }));
  expect(failed.getByText("输入不足")).toBeTruthy();
  expect(failed.getByText("在运行")).toBeTruthy();
  await user.click(failed.getByRole("button", { name: "星标：修正页眉" }));
  await user.click(screen.getByRole("button", { name: "星标会话" }));
  expect(screen.getByText("在运行")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "查看会话：修正页眉" }));
  const detail = within(screen.getByRole("dialog"));
  expect(detail.getByText("在运行")).toBeTruthy();
  app.rerender(<Dashboard {...defaults} sessions={sessions} />);
  expect(screen.queryByText("在运行")).toBeNull();
  expect(detail.getByText("输入不足")).toBeTruthy();
  app.rerender(<Dashboard {...defaults} sessions={[]} />);
  expect(screen.queryByText("在运行")).toBeNull();
});

it("先筛未达标再搜标题，空结果时可一键恢复", async () => {
  const user = setup();
  await user.click(screen.getByRole("button", { name: /^未达标/ }));
  expect(screen.queryByText("导出报表")).toBeNull();
  await user.type(screen.getByRole("searchbox"), "报表");
  expect(screen.queryByText("修正页眉")).toBeNull();
  expect((screen.getByRole("button", { name: /导出 CSV/ }) as HTMLButtonElement).disabled).toBe(true);
  await user.click(screen.getByRole("button", { name: "清除筛选" }));
  expect(screen.getByText("修正页眉")).toBeTruthy();
  expect(screen.getByText("导出报表")).toBeTruthy();
});

it("按项目筛选后达标率同步，按输入轮次排序包含后台回传", async () => {
  const user = setup();
  const titles = () => screen.getAllByRole("button", { name: /^查看会话：/ }).map(node => node.textContent);
  expect(titles()).toEqual(["修正页眉", "导出报表"]);
  await user.click(screen.getByRole("button", { name: /按输入轮次排序/ }));
  expect(titles()).toEqual(["导出报表", "修正页眉"]);
  await user.click(screen.getByRole("button", { name: /按输入轮次排序/ }));
  expect(titles()).toEqual(["修正页眉", "导出报表"]);
  await user.selectOptions(screen.getByRole("combobox", { name: "按项目筛选" }), "Alpha");
  expect(titles()).toEqual(["导出报表"]);
  expect(screen.getByText("100%")).toBeTruthy();
});

it("工具调用无法补齐 AI 轮次，列表、详情、项目与未达标筛选一致", async () => {
  const user = userEvent.setup();
  const item = { ...sessions[0], answers: 14, tools: 100, running: true };
  render(<Dashboard {...defaults} sessions={[item]} />);
  expect(screen.getByText("输入轮次 ≥ 2 轮，AI 轮次 ≥ 15 轮")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: /^未达标/ }));
  const row = within(screen.getByRole("row", { name: /导出报表/ }));
  expect(row.getByText("AI 轮次不足")).toBeTruthy();
  expect(row.getByText("在运行")).toBeTruthy();
  expect(row.getByTitle("14 / 15 轮")).toBeTruthy();
  await user.click(row.getByRole("button", { name: "查看会话：导出报表" }));
  const detail = within(screen.getByRole("dialog"));
  const progress = detail.getByRole("progressbar", { name: "AI 轮次" }) as HTMLProgressElement;
  expect([progress.value, progress.max]).toEqual([14, 15]);
  expect(detail.getByText("还差 1 轮")).toBeTruthy();
  await user.click(detail.getByRole("button", { name: "关闭" }));
  await user.click(screen.getByRole("button", { name: "项目统计" }));
  expect(within(screen.getByRole("row", { name: /Alpha/ })).getByText("0%")).toBeTruthy();
});

it("查看会话可以分别核对两项标准", async () => {
  const user = setup();
  const row = within(screen.getByRole("row", { name: /修正页眉/ }));
  expect(row.getByText("late")).toBeTruthy();
  expect(row.getByText("16:15")).toBeTruthy();
  expect(row.getByText("2026-12-29 22:05:07")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "查看会话：修正页眉" }));
  const panel = within(screen.getByRole("dialog"));
  expect(panel.getByText("late")).toBeTruthy();
  expect(panel.getByText("2026-12-29 22:05:07")).toBeTruthy();
  expect(screen.getByRole("dialog").textContent).not.toMatch(/平台|未同步/);
  expect(panel.getByText("还差 1 轮")).toBeTruthy();
  expect(panel.getByText(/工具调用 19 次/)).toBeTruthy();
  await user.click(panel.getByRole("button", { name: "关闭" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.click(screen.getByRole("button", { name: "查看会话：导出报表" }));
  const detail = screen.getByRole("dialog").textContent;
  expect(detail).toMatch(/用户轮次.*1 轮.*Shell 输出.*1 次.*前台 0.*后台回传 1.*其他输入.*0 轮/);
  expect(detail).toMatch(/终答 1.*工具步骤 14/);
});

it("输入轮次在统计和列表分别列出用户、Shell 和其他输入，详情再拆分 Shell", async () => {
  const user = userEvent.setup();
  const item = { ...sessions[0], users: 5, manual: 1, shell: 3, shellReturns: 2 };
  render(<Dashboard {...defaults} sessions={[item]} />);
  expect(screen.getByRole("region", { name: "当前筛选统计" }).textContent)
    .toMatch(/输入轮次5轮.*用户轮次 1.*Shell 输出 3.*其他 1/);
  expect(screen.getByRole("row", { name: /导出报表/ }).textContent).toMatch(/用户 1.*Shell 3.*其他 1/);
  await user.click(screen.getByRole("button", { name: "查看会话：导出报表" }));
  expect(screen.getByRole("dialog").textContent).toMatch(/前台 1.*后台回传 2.*其他输入.*1 轮/);
});

it("列表和详情可复制完整的长标题，不打开其他面板、不复制 ID", async () => {
  const user = userEvent.setup();
  const title = "标点 / 空格、".repeat(25) + "标题末尾";
  render(<Dashboard {...defaults} sessions={[{ ...sessions[0], title }]} />);
  await user.click(screen.getByRole("button", { name: `复制标题：${title}` }));
  expect(await navigator.clipboard.readText()).toBe(title);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("已复制")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: `查看会话：${title}` }));
  await navigator.clipboard.writeText("待覆盖");
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: `复制标题：${title}` }));
  expect(await navigator.clipboard.readText()).toBe(title);
  expect(screen.getByRole("dialog")).toBeTruthy();
});

it("浏览器拒绝剪贴板时提示手动复制，保留标题选区，重试可成功", async () => {
  const user = setup();
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("denied"));
  const copy = screen.getByRole("button", { name: "复制标题：修正页眉" });
  await user.click(copy);
  expect(screen.getByText(/请手动复制/)).toBeTruthy();
  expect(window.getSelection()?.toString()).toBe("修正页眉");
  await user.click(copy);
  expect(await navigator.clipboard.readText()).toBe("修正页眉");
  expect(screen.queryByText(/请手动复制/)).toBeNull();
});

it("25 条一页，上下页码同步，按 ID 搜索从首页开始", async () => {
  const user = userEvent.setup();
  const scroll = vi.fn();
  const data = Array.from({ length: 51 }, (_, i) => ({
    ...sessions[0], id: `ses_lookup_${i}`, title: `记录 ${i}`,
  }));
  render(<Dashboard {...defaults} sessions={data} />);
  screen.getByRole("region", { name: "会话明细" }).scrollIntoView = scroll;
  const visible = () => screen.getAllByRole("button", { name: /^查看会话：/ });
  expect(visible()).toHaveLength(25);
  const top = within(screen.getByRole("navigation", { name: "列表顶部分页" }));
  const bottom = within(screen.getByRole("navigation", { name: "列表底部分页" }));
  await user.click(top.getByRole("button", { name: "3" }));
  expect(visible()).toHaveLength(1);
  expect(bottom.getByRole("button", { name: "3" }).getAttribute("aria-current")).toBe("page");
  await user.click(bottom.getByRole("button", { name: "上一页" }));
  expect(top.getByRole("button", { name: "2" }).getAttribute("aria-current")).toBe("page");
  expect(visible()[0].textContent).toBe("记录 25");
  expect(scroll).toHaveBeenCalledTimes(2);
  await user.type(screen.getByRole("searchbox"), "LOOKUP_50");
  expect(visible()).toHaveLength(1);
  expect(visible()[0].textContent).toBe("记录 50");
  expect(screen.queryByRole("navigation", { name: /分页/ })).toBeNull();
});

it("从项目统计进入对应的会话列表，可以收藏再取消", async () => {
  const user = setup();
  await user.click(screen.getByRole("button", { name: "项目统计" }));
  await user.click(screen.getByRole("button", { name: "查看 Alpha 的会话" }));
  expect(screen.queryByText("修正页眉")).toBeNull();
  await user.click(screen.getByRole("button", { name: "星标：导出报表" }));
  await user.click(screen.getByRole("button", { name: "星标会话" }));
  expect(screen.getByText("导出报表")).toBeTruthy();
  expect(screen.queryByText("修正页眉")).toBeNull();
  await user.click(screen.getByRole("button", { name: "取消星标：导出报表" }));
  expect(screen.queryByText("导出报表")).toBeNull();
});

it("浏览器禁止写入本地存储时仍能使用本页星标", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  const user = setup();
  await user.click(screen.getByRole("button", { name: "星标：导出报表" }));
  await user.click(screen.getByRole("button", { name: "星标会话" }));
  expect(screen.getByText("导出报表")).toBeTruthy();
});

it("从项目统计查看搜索结果时，不重新引入被关键词排除的会话", async () => {
  const user = userEvent.setup();
  const other = { ...sessions[0], id: "other", title: "调整保存按钮" };
  render(<Dashboard {...defaults} sessions={[...sessions, other]} />);
  await user.click(screen.getByRole("button", { name: "项目统计" }));
  await user.type(screen.getByRole("searchbox"), "报表");
  await user.click(screen.getByRole("button", { name: "查看 Alpha 的会话" }));
  expect(screen.getByText("导出报表")).toBeTruthy();
  expect(screen.queryByText("调整保存按钮")).toBeNull();
});

it("本机会话详情提供 OpenCode 跳转链接，示例和非法 ID 不显示", async () => {
  const user = userEvent.setup();
  const real = { ...sessions[0], id: "ses_open_01", title: "真实会话" };
  const invalid = { ...sessions[1], id: "ses_bad..02", title: "异常 ID 会话" };
  const app = render(<Dashboard {...defaults} sessions={[real, invalid]} />);

  await user.click(screen.getByRole("button", { name: "查看会话：真实会话" }));
  const detail = within(screen.getByRole("dialog"));
  const link = detail.getByRole("link", { name: "在 OpenCode 中打开" });
  expect(link.getAttribute("href")).toBe("opencode://session/ses_open_01");
  await user.click(detail.getByRole("button", { name: "关闭" }));

  await user.click(screen.getByRole("button", { name: "查看会话：异常 ID 会话" }));
  expect(within(screen.getByRole("dialog")).queryByRole("link", { name: "在 OpenCode 中打开" })).toBeNull();
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "关闭" }));

  await user.click(screen.getByRole("button", { name: "统计规则" }));
  expect(within(screen.getByRole("dialog")).queryByRole("link", { name: "在 OpenCode 中打开" })).toBeNull();
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "关闭" }));

  app.rerender(<Dashboard {...defaults} demo sessions={[real]} />);
  await user.click(screen.getByRole("button", { name: "查看会话：真实会话" }));
  expect(within(screen.getByRole("dialog")).queryByRole("link", { name: "在 OpenCode 中打开" })).toBeNull();
});
