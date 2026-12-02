const { test, expect } = require("@playwright/test");

test("serves the development scaffold", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Adaptive Perps" })).toBeVisible();
  await expect(page.getByText("Local development scaffold. Trading is unavailable.")).toBeVisible();
});
