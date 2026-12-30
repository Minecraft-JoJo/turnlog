import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const baseURL = "http://127.0.0.1:3177";

export default defineConfig({
  testDir: "e2e",
  use: { baseURL, timezoneId: "Asia/Shanghai", locale: "zh-CN" },
  webServer: {
    command: "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3177",
    env: {
      TURNLOG_DB: resolve("test-results/sessions.db"),
      NEXT_TELEMETRY_DISABLED: "1",
    },
    url: baseURL,
    reuseExistingServer: false,
  },
});
