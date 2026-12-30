// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionApp } from "../components/SessionApp";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const today = "2026-12-30";
const snapshot = {
  today, day: today, updated: "14:05",
  sessions: [{ id: "cur", running: false, firstAt: new Date(2026,11,30,10).getTime(), day: today, time: "13:20", project: "App", title: "本机夹具", users: 2, manual: 1, shell: 1, shellReturns: 0, answers: 15, finals: 1, tools: 12 }],
};
const failed = { today, day: today, sessions: null };
const starKey = "turnlog:local:stars:v1";
const ignoredKey = "turnlog:local:ignored:v1";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 30, 14, 5));
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  refresh.mockClear();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("首次读取失败不显示示例或空统计，不清掉星标；恢复后按实际会话加载", () => {
  localStorage.setItem(starKey, '["cur","past"]');
  const app = render(<SessionApp snapshot={failed} />);
  expect(screen.queryByRole("alert")?.textContent).toContain("无法读取本机会话");
  expect(screen.queryByText("本地达标率")).toBeNull();
  expect(screen.queryByText("75%")).toBeNull();
  expect(localStorage.getItem(starKey)).toBe('["cur","past"]');
  fireEvent.click(screen.getByRole("button", { name: "刷新数据" }));
  expect(refresh).toHaveBeenCalledOnce();
  app.rerender(<SessionApp snapshot={snapshot} />);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("button", { name: "取消星标：本机夹具" })).toBeTruthy();
  expect(localStorage.getItem(starKey)).toBe('["cur","past"]');
  app.rerender(<SessionApp snapshot={{ ...snapshot, day: "2024-02-29", sessions: [
    { ...snapshot.sessions[0], id: "past", day: "2024-02-29", title: "早期星标" },
  ] }} />);
  expect(screen.getByRole("button", { name: "取消星标：早期星标" })).toBeTruthy();
  expect(screen.queryByText("本机夹具")).toBeNull();
});

it("同日失败保留最后成功时间与筛选，恢复后替换计数，跨日不带出旧快照", () => {
  const app = render(<SessionApp snapshot={snapshot} />);
  expect(screen.queryByText("100%")).toBeTruthy();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "夹具" } });
  app.rerender(<SessionApp snapshot={failed} />);
  expect(screen.getByRole("alert").textContent).toContain("14:05");
  expect(screen.getByText("本机夹具")).toBeTruthy();
  app.rerender(<SessionApp snapshot={{ ...snapshot, updated: "14:07", sessions: [{ ...snapshot.sessions[0], users: 1, shell: 0 }] }} />);
  expect(screen.queryByRole("alert")).toBeNull();
  expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("夹具");
  expect(screen.getByText("输入不足")).toBeTruthy();
  app.rerender(<SessionApp snapshot={{ today: "2026-12-31", day: "2026-12-31", sessions: null }} />);
  expect(screen.getByRole("alert").textContent).not.toContain("14:07");
  expect(screen.queryByText("本机夹具")).toBeNull();
});

it("切换到另一个日期读取失败时不沿用上个日期的结果或导出", () => {
  const app = render(<SessionApp snapshot={snapshot} />);
  app.rerender(<SessionApp snapshot={{ ...failed, day: "2024-02-29" }} />);
  expect(screen.getByRole("alert").textContent).toContain("无法读取本机会话");
  expect(screen.queryByText("本机夹具")).toBeNull();
  expect((screen.getByRole("button", { name: "导出 CSV" }) as HTMLButtonElement).disabled).toBe(true);
});

it("手动关闭警告后仅前台每分钟刷新，页面恢复可见时重读，卸载后停止", () => {
  localStorage.setItem("turnlog:local:alerts:enabled", "off");
  const app = render(<SessionApp snapshot={snapshot} />);
  const minute = () => act(() => vi.advanceTimersByTime(60_000));
  minute();
  expect(refresh).toHaveBeenCalledTimes(1);
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  minute();
  expect(refresh).toHaveBeenCalledTimes(1);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  fireEvent(document, new Event("visibilitychange"));
  expect(refresh).toHaveBeenCalledTimes(2);
  app.unmount();
  minute();
  fireEvent(document, new Event("visibilitychange"));
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(fetch).not.toHaveBeenCalled();
});

it("示例在浏览器内切日和刷新，星标与本机隔离", () => {
  localStorage.setItem(starKey, '["cur"]');
  render(<SessionApp snapshot="demo" />);
  expect(screen.queryByText("75%")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^星标：修复 Markdown/ }));
  vi.setSystemTime(new Date(2027, 0, 1, 0, 5));
  fireEvent.click(screen.getByRole("button", { name: "刷新数据" }));
  expect(screen.getByText(/2027年1月1日/)).toBeTruthy();
  expect(localStorage.getItem("turnlog:demo:stars:v1")).toContain("demo-2026-12-30-0");
  fireEvent.click(screen.getByRole("button", { name: "前一天" }));
  fireEvent.click(screen.getByRole("button", { name: "前一天" }));
  fireEvent.click(screen.getByRole("button", { name: "刷新数据" }));
  expect(screen.getByRole("button", { name: /^取消星标：修复 Markdown/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "今天" }));
  fireEvent.click(screen.getByRole("button", { name: "后一天" }));
  expect(screen.getByText("当天暂无会话")).toBeTruthy();
  expect(localStorage.getItem(starKey)).toBe('["cur"]');
  expect(refresh).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("选过的未来日期变成今天后，点今天可恢复跨午夜自动跟随", () => {
  window.history.replaceState(null, "", "?demo=1&date=2026-12-31");
  render(<SessionApp snapshot="demo" />);
  expect(screen.getByText("当天暂无会话")).toBeTruthy();
  vi.setSystemTime(new Date(2026, 11, 31, 0, 5));
  fireEvent.click(screen.getByRole("button", { name: "刷新数据" }));
  expect(screen.getByText(/2026年12月31日/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "今天" }));
  vi.setSystemTime(new Date(2027, 0, 1, 0, 5));
  fireEvent.click(screen.getByRole("button", { name: "刷新数据" }));
  expect(document.querySelector<HTMLTimeElement>(".day time")?.dateTime).toBe("2027-01-01");
});

it("仅忽略指定 ID，常规统计、项目和星标排除该会话，恢复后保留星标", () => {
  const other = { ...snapshot.sessions[0], id: "other", project: "Beta", answers: 2 };
  const data = { ...snapshot, sessions: [...snapshot.sessions, other] };
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  localStorage.setItem(ignoredKey, '["past"]');
  const app = render(<SessionApp snapshot={data} />);
  const row = within(screen.getByRole("row", { name: /other/ }));
  fireEvent.click(row.getByRole("button", { name: "星标：本机夹具" }));
  fireEvent.click(row.getByRole("button", { name: "忽略：本机夹具" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("cur")).toBeTruthy();
  expect(screen.queryByText("other")).toBeNull();
  expect(screen.getByText("100%")).toBeTruthy();
  expect(screen.getByText("1 / 1 个会话达标")).toBeTruthy();
  expect(screen.queryByRole("option", { name: "Beta" })).toBeNull();
  expect(JSON.parse(localStorage.getItem(ignoredKey)!)).toEqual(["past", "other"]);
  click("项目统计");
  expect(screen.queryByRole("button", { name: "查看 Beta 的会话" })).toBeNull();
  click("星标会话");
  expect(screen.getByText("当天还没有星标会话")).toBeTruthy();
  app.unmount();
  const reopened = render(<SessionApp snapshot={data} />);
  expect(screen.queryByText("other")).toBeNull();
  click("已忽略");
  expect(screen.getByText("other")).toBeTruthy();
  expect(screen.queryByText("cur")).toBeNull();
  expect(screen.getByText("0%")).toBeTruthy();
  expect(screen.queryByRole("option", { name: "App" })).toBeNull();
  const day = "2026-12-31";
  reopened.rerender(<SessionApp snapshot={{ ...snapshot, day, sessions: [{ ...other, day, title: "已改名" }] }} />);
  expect(screen.getByText("已改名")).toBeTruthy();
  click("恢复：已改名");
  expect(screen.getByText("当天没有已忽略的会话")).toBeTruthy();
  click("星标会话");
  expect(screen.getByRole("button", { name: "取消星标：已改名" })).toBeTruthy();
  expect(localStorage.getItem(ignoredKey)).toBe('["past"]');
  expect(fetch).not.toHaveBeenCalled();
});

it("另一个标签刚写入的忽略记录在通知到达前不会被本页操作覆盖", () => {
  render(<SessionApp snapshot={snapshot} />);
  localStorage.setItem(ignoredKey, '["past"]');
  fireEvent.click(screen.getByRole("button", { name: "忽略：本机夹具" }));
  expect(JSON.parse(localStorage.getItem(ignoredKey)!)).toEqual(["past", "cur"]);
  expect(screen.getByText("当天的会话已全部忽略")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "查看已忽略的会话" }));
  expect(screen.getByText("cur")).toBeTruthy();
});

it("当前页已打开时，另一标签加星并忽略，恢复后仍出现在星标会话", () => {
  render(<SessionApp snapshot={snapshot} />);
  for (const key of [starKey, ignoredKey]) {
    localStorage.setItem(key, '["cur"]');
    fireEvent(window, new StorageEvent("storage", { key, storageArea: localStorage }));
  }
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  click("已忽略");
  click("恢复：本机夹具");
  click("星标会话");
  expect(screen.queryByText("cur")).toBeTruthy();
  expect(localStorage.getItem(starKey)).toBe('["cur"]');
});

it("切日、示例模式和读库失败不清理其他日期或本机的忽略记录", () => {
  localStorage.setItem(ignoredKey, '["cur","past"]');
  const app = render(<SessionApp snapshot={failed} />);
  app.rerender(<SessionApp snapshot={snapshot} />);
  expect(screen.queryByText("本机夹具")).toBeNull();
  app.rerender(<SessionApp snapshot="demo" />);
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  click(/^忽略：修复 Markdown/);
  click("已忽略");
  click("前一天");
  expect(screen.getByText("当天没有已忽略的会话")).toBeTruthy();
  click("今天");
  expect(screen.getByText("修复 Markdown 导出乱码问题")).toBeTruthy();
  expect(localStorage.getItem("turnlog:demo:ignored:v1")).toBe('["demo-2026-12-30-0"]');
  expect(localStorage.getItem(ignoredKey)).toBe('["cur","past"]');
});

it("忽略设置损坏或禁止写入时仍可在当前页面忽略和恢复，并告知保存限制", () => {
  localStorage.setItem(ignoredKey, "{");
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  render(<SessionApp snapshot={snapshot} />);
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  click("忽略：本机夹具");
  expect(screen.getByRole("status").textContent).toContain("仅本页生效");
  expect(screen.queryByText("本机夹具")).toBeNull();
  click("已忽略");
  click("恢复：本机夹具");
  click("会话概览");
  expect(screen.getByText("本机夹具")).toBeTruthy();
});

it("本机导出包含筛选命中的所有分页和会话 ID，排除未命中及已忽略的行", async () => {
  vi.useRealTimers();
  localStorage.setItem("turnlog:local:alerts:enabled", "off");
  const sessions = Array.from({ length: 28 }, (_, i) => ({
    ...snapshot.sessions[0], id: `row-${i}`, title: `测试会话 ${i}`, users: i === 26 ? 1 : 2, shell: i === 26 ? 0 : 1,
  }));
  const day = "2024-02-29";
  localStorage.setItem(ignoredKey, '["row-27"]');
  render(<SessionApp snapshot={{ ...snapshot, day, sessions: [
    ...sessions.map(s => ({ ...s, day, firstAt: new Date(2024, 1, 29, 10).getTime() })), ...snapshot.sessions,
  ] }} />);
  fireEvent.click(screen.getByRole("button", { name: /^已达标/ }));
  expect(screen.getAllByRole("button", { name: /^查看会话：/ })).toHaveLength(25);

  // Capture the browser download in memory, without navigating or writing a file.
  let file: Blob | undefined;
  let filename = "";
  const Anchor = HTMLAnchorElement.prototype;
  vi.spyOn(Anchor, "click").mockImplementation(function (this: HTMLAnchorElement) {
    filename = this.download;
  });
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL(blob: Blob) { file = blob; return "blob:offline"; }
    static revokeObjectURL() {}
  });
  fireEvent.click(screen.getByRole("button", { name: "导出 CSV" }));
  expect(filename).toBe("Turnlog-本机会话-2024-02-29.csv");
  expect(file).toBeInstanceOf(Blob);
  const reader = new FileReader();
  const text = new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
  });
  reader.readAsText(file!);
  const csv = await text;
  expect(csv.split("\r\n")).toHaveLength(27);
  expect(csv).not.toContain('"row-27"');
  expect(csv).toContain('"row-25"');
  expect(csv).not.toContain('"row-26"');
  expect(csv).toContain('"2024-02-29 10:00:00"');
  expect(csv).not.toContain("本机夹具");
  expect(csv).not.toMatch(/平台|未同步/);
  expect(fetch).not.toHaveBeenCalled();
});
