import { defineConfig, devices } from "@playwright/test";

// 画面の見本（preview/）を開き、スクリーンショットを screenshots/ に撮る。npm run screenshot で動かす。
// 初めて使うときは、npx playwright install chromium でブラウザを入れる。入っているChromeを使うときは PW_CHROME_PATH を付ける
const executablePath = process.env.PW_CHROME_PATH || undefined;

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  reporter: "list",
  use: {
    ...devices["iPhone 15"],
    // 画面の大きさは iPhone 15 の画面全体（393×852）にし、Chromium で撮る。画像を軽くするため、倍率は2にする
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 2,
    defaultBrowserType: "chromium",
    launchOptions: { executablePath },
  },
});
