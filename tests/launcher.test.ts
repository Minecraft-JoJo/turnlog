import { createServer } from "node:http";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { once } from "node:events";
import { expect, it, vi } from "vitest";

const load = () => createRequire(import.meta.url)("../launcher/service.cjs");

it("受管服务在窗口绑定进程前退出时，不读取项目或启动构建", () => {
  const cwd = mkdtempSync(join(tmpdir(), "turnlog-handshake-"));
  try {
    const run = (input: string) => spawnSync(process.execPath, [resolve("launcher/service.cjs"), "--managed"], {
      cwd, input, timeout: 5000, windowsHide: true,
    });
    expect(run("").status).toBe(0);
    expect(run("start\n").status).toBe(3); // Only after binding can it report missing dependencies.
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

it("根目录有小型 Windows 图形启动器，不包含浏览器运行时", () => {
  const exe = readFileSync("Turnlog.exe");
  expect(exe.length).toBeLessThan(256 * 1024);
  expect(exe.toString("ascii", 0, 2)).toBe("MZ");
  const pe = exe.readUInt32LE(0x3c);
  expect(exe.toString("ascii", pe, pe + 4)).toBe("PE\0\0");
  expect(exe.readUInt16LE(pe + 24 + 68)).toBe(2); // IMAGE_SUBSYSTEM_WINDOWS_GUI
});

it("服务就绪后交给默认浏览器，重复打开复用同一地址，退出后释放端口", async () => {
  const opened: string[] = [];
  const handler = vi.fn();
  const service = load().createService(handler, async (url: string) => { opened.push(url); }, 0);
  expect(opened).toHaveLength(0);
  await service.open();
  expect(opened).toHaveLength(0);
  try {
    await service.start();
    expect(opened[0]).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    await service.open();
    expect(opened).toEqual([opened[0], opened[0]]);
    expect(handler).not.toHaveBeenCalled();
  } finally {
    await service.close();
  }
  const reused = createServer();
  try {
    reused.listen(Number(new URL(opened[0]).port), "127.0.0.1");
    await once(reused, "listening");
  } finally {
    reused.close();
  }
});

it("端口被占用时不会打开无关页面，也不会终止占用者", async () => {
  const existing = createServer();
  existing.listen(0, "127.0.0.1");
  await once(existing, "listening");
  try {
    const address = existing.address();
    if (!address || typeof address === "string") throw new Error("Missing test port");
    const open = vi.fn();
    const service = load().createService(vi.fn(), open, address.port);
    await expect(service.start()).rejects.toMatchObject({ code: "EADDRINUSE" });
    expect(open).not.toHaveBeenCalled();
    expect(existing.listening).toBe(true);
  } finally {
    existing.close();
  }
});

it("浏览器交接失败会释放服务端口，退出后不会再打开旧地址", async () => {
  const opened: string[] = [];
  const service = load().createService(vi.fn(), async (url: string) => {
    opened.push(url);
    throw new Error("无法打开浏览器");
  }, 0);
  try {
    await expect(service.start()).rejects.toThrow("无法打开浏览器");
    await service.open();
    expect(opened).toHaveLength(1);
    const probe = createServer();
    try {
      probe.listen(Number(new URL(opened[0]).port), "127.0.0.1");
      await once(probe, "listening");
    } finally {
      probe.close();
    }
  } finally {
    await service.close();
  }
});
