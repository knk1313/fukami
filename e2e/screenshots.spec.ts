import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// 画面の見本（npm run preview:build で preview-dist/ に書き出したもの）を開き、画面ごとに screenshots/<名前>.png に撮る
const preview = pathToFileURL(resolve(__dirname, "..", "preview-dist", "index.html")).href;

async function open(page: Page, screen: "capture" | "edit") {
  await page.goto(`${preview}#${screen}`);
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `screenshots/${name}.png`, animations: "disabled" });
}

test("撮る", async ({ page }) => {
  await open(page, "capture");
  await expect(page.getByRole("button", { name: "撮る" })).toBeVisible();
  await expect(page.getByText("深度あり")).toBeVisible();
  await expect(page.getByRole("switch", { name: "シャッター音" })).toBeVisible();
  await shot(page, "capture");
});

for (const tab of [
  { name: "写り", file: "edit-look", check: "効き" },
  { name: "ぼけ", file: "edit-blur", check: "ぼけの強さ" },
  { name: "調整", file: "edit-adjust", check: "露出" },
]) {
  test(`仕上げる（${tab.name}）`, async ({ page }) => {
    await open(page, "edit");
    await page.getByRole("tab", { name: tab.name }).click();
    await expect(page.getByRole("tab", { name: tab.name })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("slider", { name: tab.check })).toBeVisible();
    await shot(page, tab.file);
  });
}
