import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";

const dir = mkdtempSync(join(tmpdir(), "turnlog-icon-"));
try {
  // A single PNG-backed ICO entry reuses the panel's own artwork.
  const png = await sharp("public/turnlog.svg", { density: 288 }).resize(64, 64).png().toBuffer();
  const header = Buffer.alloc(22);
  header.set([0, 0, 1, 0, 1, 0, 64, 64, 0, 0, 1, 0, 32, 0]);
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(header.length, 18);
  const icon = join(dir, "Turnlog.ico");
  writeFileSync(icon, Buffer.concat([header, png]));
  const csc = join(process.env.WINDIR, "Microsoft.NET", "Framework", "v4.0.30319", "csc.exe");
  execFileSync(csc, [
    "/nologo", "/target:winexe", "/optimize+", "/codepage:65001", `/win32icon:${icon}`,
    `/out:${process.argv[2] ?? "Turnlog.exe"}`, join("launcher", "Turnlog.cs"), join("launcher", "ServiceProcess.cs"),
  ], { stdio: "inherit" });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
