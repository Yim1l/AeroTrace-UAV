import { test, expect } from "@playwright/test";
test("对照、分歧、失效与重新运行", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./");
  const first = page.getByRole("button", { name: /首次分歧/ });
  await first.click();
  await expect(page.locator(".map canvas")).toHaveCount(4);
  await page.getByText("下一事件", { exact: true }).click();
  await page.getByText("上一事件", { exact: true }).click();
  await page.locator(".scroll").last().locator("button").first().click();
  await page.getByText("回放失效过程").click();
  await expect(page.getByText("暂停", { exact: true })).toBeVisible();
  await page.getByText("暂停", { exact: true }).click();
  await page.locator("article select").first().selectOption("1");
  await page.getByLabel("节点数").fill("500");
  await page.getByText("运行对照实验").click();
  await expect(page.locator("nav").first()).toContainText("/ 500");
  await page.getByText("导入日志", { exact: false }).first().click();
  await expect(page.locator("canvas").first()).toBeVisible();
  expect(errors).toEqual([]);
});
test("性能复测", async ({ page }) => {
  test.skip(!process.env.RUN_BENCH);
  test.setTimeout(180000);
  await page.goto("./?bench");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  for (const [n, T, action] of [
    [5000, 3600, "测导入阻塞"],
    [10000, 1800, "测主线程绘制"],
  ] as const) {
    const fields = page.locator("input[type=number]");
    await fields.nth(0).fill(String(n));
    await fields.nth(1).fill(String(T));
    await click("生成示例数据");
    console.log(await page.getByText(/条事件，/).innerText());
    await click(action);
    await expect(page.locator("tr")).toHaveCount(2, { timeout: 120000 });
    console.log(await page.locator("table").innerText());
    await click("清空");
  }
});
