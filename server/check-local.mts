import { dateKey, summarize } from "../lib/sessions.ts";
import { readLocal } from "./local.ts";

const now = new Date();
try {
  const sessions = await readLocal(undefined, now);
  for (const [offset, label] of [[0, "今天"], [-1, "昨天"]] as const) {
    const day = dateKey(now, offset);
    const stats = summarize(sessions.filter(row => row.day === day));
    const rate = stats.rate === null ? "—" : `${stats.rate}%`;
    console.log(`${label} ${day}：${stats.count} 个会话，达标 ${stats.passed}（${rate}），`
      + `Harness 输入 ${stats.users} 条（手动 ${stats.manual}、Shell ${stats.shell}、其他 ${stats.other}），`
      + `AI 步骤 ${stats.answers}（含终答 ${stats.finals}），工具 ${stats.tools} 次`);
  }
} catch {
  console.error("无法读取本机会话。请检查 OpenCode 数据库的位置、版本和读取权限。");
  process.exitCode = 1;
}
