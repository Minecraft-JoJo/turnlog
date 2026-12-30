// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionApp } from "../components/SessionApp";
import type { Session } from "../lib/sessions";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const hour = 3_600_000;
const firstAt = new Date(2026, 11, 29, 23, 40).getTime();
const row: Session = {
  id: "ses_test", running: false, firstAt, day: "2026-12-29", time: "23:57", project: "App", title: "核对界面",
  manual: 1, users: 1, shell: 0, shellReturns: 0, answers: 2, finals: 1, tools: 3,
};
const passed = { ...row, id: "passed", title: "已完成", users: 2, manual: 2, answers: 15, tools: 0 };
const today = "2026-12-30";
function panel(...sessions: Session[]) {
  return <SessionApp snapshot={{ today, day: today, sessions, updated: "00:40" }} />;
}
const toggle = () => fireEvent.click(screen.getByRole("switch", { name: "自动警告" }));
const dialog = () => screen.getByRole("alertdialog");
const confirm = () => fireEvent.click(within(dialog()).getByRole("button", { name: "确定" }));
const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(0); }); };
const beep = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(firstAt + hour);
  localStorage.clear();
  beep.mockClear();
  refresh.mockClear();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  vi.stubGlobal("AudioContext", class {
    state = "running";
    currentTime = 0;
    destination = {};
    resume = async () => {};
    close = async () => {};
    createGain() {
      return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
    }
    createOscillator() {
      return { frequency: { value: 0 }, connect() {}, start: beep, stop() {} };
    }
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("翻看旧会话时只提醒今天和昨天，不补发历史警告", async () => {
  const old = { ...row, id: "historic", title: "历史会话", day: "2026-12-20", firstAt: firstAt - 216 * hour };
  render(<SessionApp snapshot={{ today, day: old.day, sessions: [old, row], updated: "00:40" }} />);
  await flush();
  expect(dialog().textContent).toContain(row.title);
  expect(dialog().textContent).not.toContain(old.title);
  expect(within(dialog()).getAllByRole("listitem")).toHaveLength(1);
});

it("已忽略会话不触发到点刷新、声音或弹窗，恢复后按原时间检查", async () => {
  vi.setSystemTime(firstAt + hour - 1000);
  const current = { ...row, day: today };
  const app = render(panel(current));
  fireEvent.click(screen.getByRole("button", { name: `忽略：${row.title}` }));
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(refresh).not.toHaveBeenCalled();
  app.rerender(panel(current));
  await flush();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(beep).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "已忽略" }));
  fireEvent.click(screen.getByRole("button", { name: `恢复：${row.title}` }));
  await flush();
  expect(dialog().textContent).toContain(row.title);
  expect(beep).toHaveBeenCalledOnce();
});

it("另一标签页忽略的会话从待确认警告移除，其他提醒照常确认，保留已确认档位", async () => {
  const key = "turnlog:local:ignored:v1";
  const other = { ...row, title: "另一项", id: "other" };
  const confirmed = { ...row, id: "done", title: "确认过" };
  localStorage.setItem("turnlog:local:alerts:confirmed", '{"done":1}');
  render(panel(row, other, confirmed));
  await flush();
  expect(within(dialog()).getAllByRole("listitem")).toHaveLength(2);
  function sync(ids: string[]) {
    const newValue = JSON.stringify(ids);
    localStorage.setItem(key, newValue);
    fireEvent(window, new StorageEvent("storage", { key, newValue, storageArea: localStorage }));
  }
  sync([row.id, confirmed.id]);
  await flush();
  expect(within(dialog()).getAllByRole("listitem")).toHaveLength(1);
  expect(dialog().textContent).toContain("另一项");
  confirm();
  expect(JSON.parse(localStorage.getItem("turnlog:local:alerts:confirmed")!)).toEqual({ other: 1, done: 1 });
  sync([row.id]);
  await flush();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(beep).toHaveBeenCalledOnce();
});

it("另一标签已确认并忽略会话，本页恢复后不会再次提醒同一档", async () => {
  const current = { ...row, day: today };
  vi.setSystemTime(firstAt + hour - 1000);
  const app = render(panel(current));
  await flush();
  vi.setSystemTime(firstAt + hour);
  for (const [key, newValue] of [
    ["turnlog:local:alerts:confirmed", '{"ses_test":1}'],
    ["turnlog:local:ignored:v1", '["ses_test"]'],
  ]) {
    localStorage.setItem(key, newValue);
    fireEvent(window, new StorageEvent("storage", { key, newValue, storageArea: localStorage }));
  }
  fireEvent.click(screen.getByRole("button", { name: "已忽略" }));
  fireEvent.click(screen.getByRole("button", { name: `恢复：${row.title}` }));
  await flush();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(beep).not.toHaveBeenCalled();
  vi.setSystemTime(firstAt + 5 * hour);
  app.rerender(panel(current));
  await flush();
  expect(dialog().textContent).toContain("第 5 小时");
});

it("默认开启，手动关闭后刷新仍关闭，重新开启立即核对到期会话", async () => {
  const app = render(panel(passed));
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
  toggle();
  app.unmount();
  render(panel(row));
  await flush();
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(beep).not.toHaveBeenCalled();
  toggle();
  await flush();
  expect(dialog().textContent).toContain("核对界面");
});

it("已打开的未达标警告随快照更新运行标记，保留差额且不重复响铃", async () => {
  const app = render(panel(row));
  await flush();
  expect(within(dialog()).queryByText("在运行")).toBeNull();
  app.rerender(panel({ ...row, running: true }));
  await flush();
  expect(within(dialog()).getByText("在运行")).toBeTruthy();
  expect(dialog().textContent).toContain("输入轮次还差 1 轮");
  app.rerender(panel(row));
  await flush();
  expect(within(dialog()).queryByText("在运行")).toBeNull();
  expect(beep).toHaveBeenCalledOnce();
});

it("读取失败时警告与面板都沿用最后成功的运行状态，跨日离开统计范围后不再标记", async () => {
  const app = render(panel(row));
  await flush();
  app.rerender(panel({ ...row, running: true }));
  await flush();
  app.rerender(<SessionApp snapshot={{ today, day: today, sessions: null }} />);
  await flush();
  expect(within(dialog()).getByText("在运行")).toBeTruthy();
  app.rerender(<SessionApp snapshot={{ today: "2026-12-31", day: "2026-12-31", sessions: [], updated: "00:00" }} />);
  await flush();
  expect(within(dialog()).queryByText("在运行")).toBeNull();
  expect(dialog().textContent).toContain(row.title);
  expect(beep).toHaveBeenCalledOnce();
});

it("警告中复制标题不确认警告，也不修改确认记录", async () => {
  userEvent.setup();
  localStorage.setItem("turnlog:local:alerts:enabled", "on");
  render(panel(row));
  await flush();
  vi.useRealTimers(); // The simulated clipboard reads its Blob with an asynchronous FileReader.
  await act(async () => {
    fireEvent.click(within(dialog()).getByRole("button", { name: "复制标题：核对界面" }));
  });
  expect(await navigator.clipboard.readText()).toBe("核对界面");
  expect(dialog().textContent).toContain("已复制");
  expect(localStorage.getItem("turnlog:local:alerts:confirmed")).toBeNull();
});

it("默认自动检查；跨日期和筛选合并到期项，忽略已达标项。必须确定，刷新后不再提示同一档", async () => {
  const other = { ...row, firstAt: firstAt - 4 * hour, title: "另一项", id: "ses_other", users: 2, answers: 14, tools: 100 };
  const app = render(panel(row, other, passed));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "搜不到" } });
  await flush();
  expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
  expect(dialog().textContent).toContain("ses_test");
  expect(dialog().textContent).toContain("ses_other");
  expect(dialog().textContent).toContain("2026-12-29 23:40:00");
  expect(dialog().textContent).toContain("1 小时");
  expect(dialog().textContent).toContain("5 小时");
  expect(dialog().textContent).toContain("输入轮次还差 1 轮");
  expect(dialog().textContent).toContain("AI 轮次还差 13 轮");
  expect(dialog().textContent).toContain("AI 轮次还差 1 轮");
  expect(dialog().textContent).not.toContain("AI + 工具");
  expect(dialog().textContent).not.toContain("已完成");
  expect(beep).toHaveBeenCalledTimes(1);
  expect(fireEvent(dialog(), new Event("cancel", { cancelable: true }))).toBe(false);
  fireEvent.click(dialog());
  expect(dialog().hasAttribute("open")).toBe(true);
  app.rerender(panel(row, other, passed, { ...row, id: "added" }));
  await flush();
  expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
  expect(dialog().textContent).toContain("added");
  app.rerender(panel({ ...passed, id: row.id, title: row.title }, other, { ...row, id: "added" }));
  await flush();
  expect(dialog().textContent).toContain("现已达标");
  confirm();
  const beeps = beep.mock.calls.length;
  app.unmount();
  render(panel(row, other));
  await flush();
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(beep).toHaveBeenCalledTimes(beeps);
  expect(JSON.stringify(localStorage)).not.toContain("核对界面");
});

it("警告未确认时跨日仍保留，确认后不会因重新打开或切换开关而重复", async () => {
  const app = render(panel({ ...row, running: true }));
  await flush();
  expect(dialog().textContent).toContain("ses_test");
  app.rerender(<SessionApp snapshot={{ today: "2026-12-31", day: "2026-12-31", sessions: [], updated: "00:00" }} />);
  await flush();
  expect(dialog().textContent).toContain("ses_test");
  expect(within(dialog()).queryByText("在运行")).toBeNull();
  confirm();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  toggle();
  toggle();
  await flush();
  expect(beep).toHaveBeenCalledOnce();
});

it("在第 1、5、23 小时分别到点，用最新快照判断，确认后不会无限重复", async () => {
  vi.setSystemTime(firstAt + hour - 1000);
  const app = render(panel(row));
  await flush();
  for (const stage of [1, 5, 23]) {
    vi.setSystemTime(firstAt + stage * hour - 1000);
    app.rerender(panel(row));
    await flush();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    refresh.mockClear();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(refresh).toHaveBeenCalledOnce();
    app.rerender(panel(row));
    await flush();
    expect(dialog().textContent).toContain(`${stage} 小时`);
    confirm();
  }
  vi.setSystemTime(firstAt + 25 * hour);
  app.rerender(panel(row));
  await flush();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(beep).toHaveBeenCalledTimes(3);
});

it("后台也刷新，读库失败不使用旧数据发警告；休眠恢复只补最新一档，达标后停止", async () => {
  vi.setSystemTime(firstAt + 0.5 * hour);
  const app = render(panel(row));
  await flush();
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  refresh.mockClear();
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(refresh).toHaveBeenCalledOnce();
  vi.setSystemTime(firstAt + 6 * hour);
  app.rerender(<SessionApp snapshot={{ today, day: today, sessions: null }} />);
  await flush();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  app.rerender(panel(row));
  await flush();
  expect(dialog().textContent).toContain("5 小时");
  expect(dialog().textContent).not.toContain("1 小时");
  confirm();
  vi.setSystemTime(firstAt + 23 * hour);
  app.rerender(panel({ ...passed, id: row.id }));
  await flush();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  toggle();
  app.rerender(panel(row));
  await flush();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(beep).toHaveBeenCalledOnce();
  refresh.mockClear();
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(refresh).not.toHaveBeenCalled();
});

it("声音或本地存储不可用仍能看到警告；示例不触发真实提醒", async () => {
  vi.stubGlobal("AudioContext", undefined);
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("unavailable"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("unavailable"); });
  const app = render(panel(row));
  await flush();
  expect(dialog().textContent).toMatch(/声音/);
  confirm();
  app.rerender(panel(row));
  await flush();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  app.rerender(<SessionApp snapshot="demo" />);
  await flush();
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});
