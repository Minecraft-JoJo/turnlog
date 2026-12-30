// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Dashboard } from "../components/Dashboard";
import type { Session } from "../lib/sessions";

const firstAt = new Date(2026, 11, 29, 22, 5, 7).getTime();
const sessions: Session[] = [
  { id: "cur", running: false, firstAt, day: "2026-12-30", time: "12:10", project: "Alpha", title: "导出报表", users: 2, manual: 1, shell: 1, shellReturns: 1, answers: 15, finals: 1, tools: 10 },
  { id: "late", running: false, firstAt, day: "2026-12-30", time: "16:15", project: "Beta", title: "修正页眉", users: 1, manual: 1, shell: 0, shellReturns: 0, answers: 18, finals: 1, tools: 19 },
  { id: "prev", running: false, firstAt: firstAt-36_000_000, day: "2026-12-29", time: "14:10", project: "Alpha", title: "清理样式", users: 3, manual: 1, shell: 1, shellReturns: 0, answers: 3, finals: 1, tools: 11 },
];

function setup() {
  const user = userEvent.setup();
  render(<Dashboard today="2026-12-30" sessions={sessions} onRefresh={() => {}} />);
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
  await user.click(screen.getByRole("button", { name: "昨天" }));
  expect(screen.getByText("清理样式")).toBeTruthy();
  expect(screen.getByText("0%")).toBeTruthy();
  expect(screen.queryByText("导出报表")).toBeNull();
});

it("运行标记与达标状态并列，筛选和星标保留标记，空闲时列表与打开的详情同步移除", async () => {
  const user = userEvent.setup();
  const running = sessions.map(row => ({ ...row, running: true }));
  const props = { today: sessions[0].day, onRefresh: () => {} };
  const app = render(<Dashboard {...props} sessions={running} />);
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
  app.rerender(<Dashboard {...props} sessions={sessions} />);
  expect(screen.queryByText("在运行")).toBeNull();
  expect(detail.getByText("输入不足")).toBeTruthy();
  app.rerender(<Dashboard {...props} sessions={[]} />);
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
  render(<Dashboard today={item.day} sessions={[item]} onRefresh={() => {}} />);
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
  render(<Dashboard today={item.day} sessions={[item]} onRefresh={() => {}} />);
  expect(screen.getByRole("region", { name: "当前筛选统计" }).textContent)
    .toMatch(/输入轮次5轮.*用户轮次 1.*Shell 输出 3.*其他 1/);
  expect(screen.getByRole("row", { name: /导出报表/ }).textContent).toMatch(/用户 1.*Shell 3.*其他 1/);
  await user.click(screen.getByRole("button", { name: "查看会话：导出报表" }));
  expect(screen.getByRole("dialog").textContent).toMatch(/前台 1.*后台回传 2.*其他输入.*1 轮/);
});

it("列表和详情可复制完整的长标题，不打开其他面板、不复制 ID", async () => {
  const user = userEvent.setup();
  const title = "标点 / 空格、".repeat(25) + "标题末尾";
  render(<Dashboard today={sessions[0].day} sessions={[{ ...sessions[0], title }]} onRefresh={() => {}} />);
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
  render(<Dashboard today="2026-12-30" sessions={data} onRefresh={() => {}} />);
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
  render(<Dashboard today="2026-12-30" sessions={[...sessions, other]} onRefresh={() => {}} />);
  await user.click(screen.getByRole("button", { name: "项目统计" }));
  await user.type(screen.getByRole("searchbox"), "报表");
  await user.click(screen.getByRole("button", { name: "查看 Alpha 的会话" }));
  expect(screen.getByText("导出报表")).toBeTruthy();
  expect(screen.queryByText("调整保存按钮")).toBeNull();
});
