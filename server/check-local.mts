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
      + `输入轮次 ${stats.users} 轮（用户轮次 ${stats.manual} 轮、Shell 输出 ${stats.shell} 次`
      + `〔前台 ${stats.shell - stats.shellReturns}、后台回传 ${stats.shellReturns}〕、其他输入 ${stats.other} 轮），`
      + `AI 轮次 ${stats.answers} 轮（含终答 ${stats.finals}），工具 ${stats.tools} 次`);
  }
} catch {
  console.error("无法读取本机会话。请检查 OpenCode 数据库的位置、版本和读取权限。");
  process.exitCode = 1;
}
