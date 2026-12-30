import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-30T14:30:00+08:00"));
  await page.goto("/?demo=1");
  await expect(page.getByText("75%")).toBeVisible();
});

test("详情、规则和键盘焦点", async ({ page }) => {
  const open = page.getByRole("button", { name: /查看会话：修复 Markdown/ });
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("8 个 AI 步骤");
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await page.getByRole("button", { name: "统计规则" }).click();
  await expect(page.getByRole("dialog")).toContainText("15");
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox")).not.toBeFocused();
  await page.getByRole("button", { name: "关闭" }).click();
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox")).toBeFocused();
});

test("刷新不改变同一天的记录；CSV 仅有当前筛选的项目", async ({ page }) => {
  await page.getByRole("combobox", { name: "按项目筛选" }).selectOption("LumiMD");
  const titles = page.getByRole("button", { name: /^查看会话：/ });
  await expect(titles).toHaveCount(4);
  await page.getByRole("button", { name: "刷新数据" }).click();
  await expect(page.getByRole("status")).toContainText("示例数据");
  await expect(titles).toHaveCount(4);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /导出 CSV/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toContain("2026-12-30");
  const csv = await (await file.createReadStream()).toArray();
  const lines = Buffer.concat(csv).toString().split("\r\n");
  expect(lines).toHaveLength(5);
  expect(lines.slice(1).every(line => line.includes('"LumiMD"'))).toBe(true);
});

test("星标在刷新后保留，跨两天清理且不存正文", async ({ page }) => {
  await page.getByRole("button", { name: /^星标：修复 Markdown/ }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: /^取消星标：修复 Markdown/ })).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("导出乱码");
  await page.clock.setFixedTime(new Date("2027-01-01T00:01:00+08:00"));
  await page.getByRole("button", { name: "刷新数据" }).click();
  await expect(page.getByText(/2027年1月1日/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).not.toContain("2026-12-30");
});

test("窄屏、平板和桌面不产生横向溢出，可在移动端打开会话", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [[1440, 900], [1024, 768], [844, 390], [768, 1024], [390, 844], [375, 812], [320, 640]]) {
    await page.setViewportSize({ width, height });
    await expect(page.getByRole("button", { name: /查看会话：修复 Markdown/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px`).toBeLessThanOrEqual(width);
  }
  await page.getByRole("button", { name: /查看会话：修复 Markdown/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "关闭" }).click();
  await page.getByRole("button", { name: "项目统计" }).click();
  await page.getByRole("button", { name: "查看 LumiMD 的会话" }).click();
  await expect(page.getByRole("button", { name: /^查看会话：/ })).toHaveCount(4);
});

test("浅色与深色的主要页面通过 WCAG A / AA 自动检查", async ({ page }) => {
  await expect(page.locator(".dashboard")).toHaveAttribute("data-theme", "dark");
  for (const dark of [true, false]) {
    if (!dark) await page.getByRole("button", { name: "切换到浅色模式" }).click();
    await page.evaluate(() => Promise.all(document.getAnimations().map(animation => animation.finished)));
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(violations.map(v => [v.id, v.nodes.slice(0, 2).map(n => n.failureSummary)])).toEqual([]);
  }
});

test("手机可按工具调用排序，单页示例显示完整 ID 和首次发送时间", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const sort = page.getByRole("combobox", { name: "会话排序" });
  await expect(sort).toBeVisible({ timeout: 2000 });
  await sort.selectOption("tools-desc");
  const titles = page.getByRole("button", { name: /^查看会话：/ });
  await expect(titles.first()).toContainText("重构课件目录树组件");
  await expect(titles).toHaveCount(12);
  await expect(page.locator(".session-identity code").first()).toContainText("demo-2026-12-30-5");
  await expect(page.locator(".col-firstAt time").first()).toContainText("2026-12-30 11:14:00");
  await expect(page.getByRole("navigation", { name: /分页/ })).toHaveCount(0);
  await expect(titles.first()).toBeInViewport();
  await expect(titles.first()).toContainText("重构课件目录树组件");
});
