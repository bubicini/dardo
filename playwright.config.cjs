const { defineConfig } = require("@playwright/test");

const url = "http://127.0.0.1:3100";

module.exports = defineConfig({
  testDir: "./tests/browser",
  use: {
    baseURL: url,
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
  },
  webServer: {
    command: "pnpm --filter @adaptive-perps/web start --hostname 127.0.0.1 --port 3100",
    url,
    reuseExistingServer: false,
  },
});
