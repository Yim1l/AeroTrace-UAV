import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  use: {
    channel: process.platform === "win32" ? "msedge" : "chromium",
    baseURL: "http://127.0.0.1:4196/AeroTrace-UAV/",
  },
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4196 --strictPort",
    port: 4196,
  },
});
