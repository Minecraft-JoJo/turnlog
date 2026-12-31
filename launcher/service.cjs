const host = "127.0.0.1";

function createService(handler, openBrowser, port = 3178) {
  const { once } = process.getBuiltinModule("node:events");
  const { createServer } = process.getBuiltinModule("node:http");
  const server = createServer(handler);

  async function open() {
    if (server.listening) await openBrowser(`http://${host}:${server.address().port}/`);
  }

  async function close() {
    if (!server.listening) return;
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }

  async function start() {
    server.listen(port, host);
    await once(server, "listening");
    try {
      await open();
    } catch (error) {
      await close();
      throw error;
    }
  }

  return { start, open, close };
}

module.exports = { createService };

async function main() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 24 && !(major === 22 && minor >= 13)) process.exit(2);
  process.env.NODE_ENV = "production";
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  const { existsSync } = process.getBuiltinModule("node:fs");
  if (!existsSync("node_modules/next/dist/bin/next")) process.exit(3);
  if (!existsSync(".next/BUILD_ID")) {
    process.stdout.write("TURNLOG_BUILDING\n");
    const { spawnSync } = process.getBuiltinModule("node:child_process");
    const build = spawnSync(process.execPath, [require.resolve("next/dist/bin/next"), "build"], {
      stdio: "ignore", windowsHide: true,
    });
    if (build.status !== 0) process.exit(4);
    process.stdout.write("TURNLOG_STARTING\n");
  }

  const port = process.argv.includes("--self-test") ? 0 : 3178;
  const { default: next } = await import("next");
  const app = next({ dev: false, hostname: host, port });
  await app.prepare();
  const service = createService(app.getRequestHandler(), url => {
    process.stdout.write(`TURNLOG_READY ${url}\n`);
  }, port);
  await service.start();

  // A normal window close gives the server a chance to release its resources.
  process.stdin.once("end", async () => {
    await service.close();
    await app.close();
    process.exit(0);
  });
  process.stdin.resume();
}

if (require.main === module) {
  const start = () => main().catch(error => process.exit(error.code === "EADDRINUSE" ? 5 : 1));
  // Do not spawn a build worker until the Windows job owns this process.
  // If the launcher exits before the handshake, the input pipe closes and Node exits.
  if (process.argv.includes("--managed")) process.stdin.once("data", start);
  else start();
}
