import type { Metadata } from "next";
import "@fontsource-variable/public-sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "Turnlog · 会话统计",
  description: "按日期和项目核对 OpenCode Harness 的输入消息、AI 步骤及工具调用次数。",
  icons: { icon: "/turnlog.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
