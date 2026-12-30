import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Headless Chromium normally hides the scrollbar, masking layout shifts on Windows.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-30T14:30:00+08:00"));
  await page.goto("/?demo=1");
  await expect(page.getByText("75%")).toBeVisible();
});

test("详情、规则和键盘焦点", async ({ page }) => {
  const open = page.getByRole("button", { name: /查看会话：修复 Markdown/ });
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").getByText("在运行")).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("AI 轮次 18");
  await expect(page.getByRole("dialog")).toContainText("前台 1 次 · 后台回传 1 次");
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await page.getByRole("button", { name: "统计规则" }).click();
  await expect(page.getByRole("dialog")).toContainText("AI 轮次 ≥ 15 轮");
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox")).not.toBeFocused();
  await page.getByRole("button", { name: "关闭" }).click();
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox")).toBeFocused();
});

test("复制只写入完整标题，缩略的标题和详情使用同一内容", async ({ page }) => {
  await page.setViewportSize({ width: 910, height: 780 });
  const written: string[] = [];
  await page.exposeFunction("recordCopy", (value: string) => written.push(value));
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
    value: { writeText: Reflect.get(window, "recordCopy") },
  }));
  const title = "修复 Markdown 导出乱码问题";
  await page.getByRole("button", { name: `复制标题：${title}` }).click();
  await expect(page.getByText("已复制")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: `查看会话：${title}` }).click();
  const detail = page.getByRole("dialog");
  await detail.getByRole("button", { name: `复制标题：${title}` }).click();
  await expect(detail.getByText("已复制")).toBeVisible();
  expect(written).toEqual([title, title]);
});

test("切日时统计与列表过渡，减少动态效果时立即切换，快速输入保持焦点", async ({ page }) => {
  for (const reduced of [false, true]) {
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    const animated = await page.evaluate(async yesterday => {
      await Promise.allSettled(document.getAnimations().map(a => a.finished));
      const effects = new Set<string>();
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(".period button"));
      buttons.find(b => b.textContent === (yesterday ? "前一天" : "今天"))!.click();
      for (let i = 0; i < 30; i++) {
        await new Promise(requestAnimationFrame);
        for (const animation of document.getAnimations()) {
          const effect = animation.effect as KeyframeEffect;
          const target = effect.target;
          if (effect.getKeyframes().some(f => f.opacity !== undefined)) {
            if (target?.closest(".metrics") || effect.pseudoElement?.includes("stats")) effects.add("stats");
            if (target?.closest(".results") || effect.pseudoElement?.includes("rows")) effects.add("rows");
          }
        }
        if (effects.size === 2) break;
      }
      return [...effects].sort();
    }, !reduced);
    await expect(page.locator(".sessions tbody tr")).toHaveCount(reduced ? 12 : 9);
    expect(animated).toEqual(reduced ? [] : ["rows", "stats"]);
  }
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const search = page.getByRole("searchbox");
  await search.fill("不存在");
  await search.fill("Markdown");
  await expect(search).toBeFocused();
  await expect(page.locator(".sessions tbody tr")).toHaveCount(1);
});

test("面板淡出结束后，旧统计和列表在快照释放前保持透明", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const projectTab = page.getByRole("button", { name: "项目统计" });
  const opacity = await projectTab.evaluate(async (button: HTMLButtonElement) => {
    await Promise.allSettled(document.getAnimations().map(a => a.finished));
    button.click();
    for (let frame = 0; frame < 120; frame++) {
      await new Promise(requestAnimationFrame);
      const values: Record<string, string> = {};
      for (const animation of document.getAnimations()) {
        const effect = animation.effect as KeyframeEffect;
        const pseudo = effect.pseudoElement;
        if (!pseudo?.startsWith("::view-transition-old(turnlog-") ||
            !effect.getKeyframes().some(k => k.opacity !== undefined)) continue;
        // Inspect the exact end of each fade while the other snapshots are still live.
        animation.finish();
        values[pseudo] = getComputedStyle(document.documentElement, pseudo).opacity;
      }
      if (Object.keys(values).length) return values;
    }
  });
  expect(opacity).toEqual({
    "::view-transition-old(turnlog-stats)": "0",
    "::view-transition-old(turnlog-rows)": "0",
  });
});

test("开关统计规则和切换长短列表时主界面保持对齐", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => document.fonts.ready);
  const layout = () => page.locator(".topbar, main").evaluateAll(elements =>
    elements.map(element => {
      const { left, width } = element.getBoundingClientRect();
      return { left, width };
    }));
  const initial = await layout();
  await page.getByRole("button", { name: "统计规则" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await layout()).toEqual(initial);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).toHaveCount(0);
  expect(await layout()).toEqual(initial);
  await page.getByRole("button", { name: "星标会话" }).click();
  await expect(page.getByText("当天还没有星标会话")).toBeVisible();
  expect(await layout()).toEqual(initial);
});

test("弹窗退出期间恢复焦点，退出结束后移除，减少动态效果时跳过淡出", async ({ page }) => {
  const trigger = page.getByRole("button", { name: "统计规则" });
  for (const reduced of [false, true]) {
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    await trigger.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const fading = await page.locator("dialog").evaluate(async dialog => {
      await Promise.allSettled(dialog.getAnimations().map(a => a.finished));
      dialog.querySelector<HTMLButtonElement>(".close")!.click();
      await new Promise(requestAnimationFrame);
      return dialog.getAnimations().some(a => (a.effect as KeyframeEffect).getKeyframes().some(k => k.opacity === "0"));
    });
    expect(fading).toBe(!reduced);
    await expect(trigger).toBeFocused();
    await expect(page.locator("dialog")).toHaveCount(0);
  }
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

test("星标在刷新和跨日后保留，只保存 ID", async ({ page }) => {
  await page.getByRole("button", { name: /^星标：修复 Markdown/ }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: /^取消星标：修复 Markdown/ })).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("导出乱码");
  await page.clock.setFixedTime(new Date("2027-01-01T00:01:00+08:00"));
  await page.getByRole("button", { name: "刷新数据" }).click();
  await expect(page.getByText(/2027年1月1日/)).toBeVisible();
  await page.getByRole("button", { name: "前一天" }).click();
  await page.getByRole("button", { name: "前一天" }).click();
  await expect(page.getByRole("button", { name: /^取消星标：修复 Markdown/ })).toBeVisible();
});

test("详情忽略、单独搜索和导出，刷新后可从窄屏列表恢复", async ({ page }) => {
  const title = "会话统计面板设计与实现";
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button(`查看会话：${title}`).click();
  await page.getByRole("dialog").getByRole("button", { name: "忽略会话" }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(button(`查看会话：${title}`)).toHaveCount(0);
  await expect(page.getByText("9 / 11 个会话达标")).toBeVisible();
  await expect(page.locator(".session-title:focus")).toHaveCount(1);
  await button("忽略：补充登录模块单元测试").click();
  await page.reload();
  await expect(page.getByText("9 / 10 个会话达标")).toBeVisible();
  await page.setViewportSize({ width: 320, height: 640 });
  await button("已忽略").click();
  await expect(page.getByText("0 / 2 个会话达标")).toBeVisible();
  await expect(page.getByRole("row", { name: /会话统计面板/ }).getByText("在运行")).toBeVisible();
  await page.getByRole("searchbox").fill("demo-2026-12-30-2");
  await expect(page.locator(".session-title")).toHaveCount(1);
  const downloaded = page.waitForEvent("download");
  await button("导出 CSV").click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toContain("已忽略");
  const csv = Buffer.concat(await (await file.createReadStream()).toArray()).toString();
  expect(csv.split("\r\n")).toHaveLength(2);
  expect(csv).toContain(title);
  expect(csv).not.toContain("补充登录模块");
  await button("清空搜索").click();
  await button(`恢复：${title}`).press("Enter");
  await expect(button("查看会话：补充登录模块单元测试")).toBeFocused();
  await button("查看会话：补充登录模块单元测试").click();
  await page.getByRole("dialog").getByRole("button", { name: "恢复会话" }).click();
  await expect(page.getByText("当天没有已忽略的会话")).toBeVisible();
  await expect(button("导出 CSV")).toBeDisabled();
  await button("会话概览").click();
  await expect(page.getByText("75%")).toBeVisible();
});

test("示例整页刷新后保留选中日，回到今天仍是示例模式", async ({ page }) => {
  const date = page.locator(".day time");
  await page.getByRole("button", { name: "前一天" }).click();
  await expect(date).toHaveAttribute("datetime", "2026-12-29");
  await page.reload();
  await expect(date).toHaveAttribute("datetime", "2026-12-29");
  await expect(page.getByRole("switch")).toHaveCount(0);
  await page.getByRole("button", { name: "今天" }).click();
  await expect(page).toHaveURL("/?demo=1");
  await expect(page.getByText("75%")).toBeVisible();
});

test("月历可在手机、横屏和桌面上切换年份，键盘选日或退出", async ({ page }) => {
  const trigger = page.getByRole("button", { name: /选择日期/ });
  const calendar = page.getByRole("dialog", { name: "选择日期" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [[320, 640], [375, 812], [640, 760], [844, 390], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await trigger.click();
    await expect(calendar.getByRole("button", { name: "2026年12月30日" })).toBeFocused();
    await calendar.getByRole("button", { name: "下一年" }).click();
    await calendar.getByRole("button", { name: "下个月" }).click();
    await expect(calendar.getByRole("button", { name: "2028年1月31日" })).toBeInViewport();
    expect(await calendar.evaluate(c => {
      const r = c.getBoundingClientRect();
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    }), `${width}px`).toBe(true);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(trigger).toContainText("2026年12月30日");
    expect(await page.locator(".heading").evaluate(el =>
      el.querySelector(".heading-actions")!.getBoundingClientRect().top -
      el.querySelector("h1")!.getBoundingClientRect().top
    ), `${width}px 标题与操作区最多两行`).toBeLessThan(75);
  }
  await trigger.press("Enter");
  await page.keyboard.press("Shift+PageUp");
  await page.keyboard.press("PageUp");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(trigger).toContainText("2025年12月7日");
  await expect(trigger).toBeFocused();
  await expect(page.locator(".session-identity code").first()).toContainText("demo-2025-12-07-");
  await page.getByRole("button", { name: "今天" }).click();
  await page.getByRole("button", { name: "后一天" }).click();
  await expect(page.getByText("当天暂无会话")).toBeVisible();
  await expect(page.getByRole("button", { name: "导出 CSV" })).toBeDisabled();
});

test("窄屏、平板和桌面不产生横向溢出，可在移动端打开会话", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [[1440, 900], [1024, 768], [981, 768], [901, 720], [844, 390], [801, 768], [768, 1024], [390, 844], [375, 812], [320, 640]]) {
    await page.setViewportSize({ width, height });
    await expect(page.getByRole("button", { name: /查看会话：修复 Markdown/ })).toBeVisible();
    expect(await page.locator("h1").evaluate(title =>
      title.getBoundingClientRect().height <= Math.ceil(parseFloat(getComputedStyle(title).lineHeight))
    ), `${width}px 标题不换行`).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px`).toBeLessThanOrEqual(width);
    await expect(page.getByRole("row", { name: /修复 Markdown/ }).getByText("在运行")).toBeVisible();
    await expect(page.getByRole("row", { name: /会话统计面板设计/ }).getByText("在运行")).toBeVisible();
    const short = page.getByRole("row", { name: /补充登录模块/ }).getByText("AI 轮次不足");
    await expect(short).toBeVisible();
    expect(await short.evaluate(badge =>
      badge.getBoundingClientRect().right <= badge.closest("td")!.getBoundingClientRect().right
    ), `${width}px：未达标提示不越出状态列`).toBe(true);
    await expect(page.getByRole("button", { name: "已忽略", exact: true })).toBeInViewport();
    expect(await page.locator(".topbar, nav, th button, .input-sources, .title-line, .running-label").evaluateAll(nodes =>
      nodes.some(node => node.scrollWidth > node.clientWidth + 1)), `${width}px`).toBe(false);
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
    for (const calendar of [false, true]) {
      if (calendar) await page.getByRole("button", { name: /选择日期/ }).click();
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(violations.map(v => [v.id, v.nodes.slice(0, 2).map(n => n.failureSummary)])).toEqual([]);
      if (calendar) await page.keyboard.press("Escape");
    }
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
