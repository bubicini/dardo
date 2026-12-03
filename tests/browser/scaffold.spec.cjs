const { test, expect } = require("@playwright/test");

test("serves the development scaffold", async ({ page }) => {
  await page.goto("/inspect");
  await expect(page.getByRole("heading", { name: "Dardo" })).toBeVisible();
  await expect(page.getByText("Local balances require a running fixture validator.")).toBeVisible();
});
