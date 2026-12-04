const { test, expect } = require("@playwright/test");
const { Keypair, Transaction } = require("@solana/web3.js");
const { attachTerminal, createTerminalFixture } = require("../support/terminal.cjs");

test("switching between registered mints builds the signed wire for the selected market", async ({ page }) => {
  const { DEFAULT_MINT } = await import("../../packages/sdk/market.ts");
  const fixture = await createTerminalFixture();
  const mint = Keypair.generate().publicKey;
  const second = await fixture.addMarket(mint);
  for (let i = 0; i < 63; i++) {
    await fixture.publish();
    await second.publish();
  }
  await second.activate();
  fixture.executionMints = [String(mint)];
  await attachTerminal(page, fixture);
  await page.route("**/api/market-data?**", async route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.has("status")) return route.fulfill({ json: { required: true, open: true } });
    if (query.has("stream")) return route.fulfill({ status: 204 });
    if (query.has("q")) return route.fulfill({ json: { markets: [{ mint: String(mint), symbol: "SECOND", name: "Second market fixture" }] } });
    return route.fulfill({ json: { mint: query.get("mint"), timeframe: query.get("interval"), candles: [], state: "empty" } });
  });

  await page.goto("/#trade");
  await page.locator("#connect").click();
  await page.getByRole("button", { name: "Phantom", exact: true }).click();
  const margin = page.getByLabel("Margin in SOL", { exact: true });
  await margin.fill("0.5");
  await page.getByRole("button", { name: "Review long", exact: true }).click();
  await expect(page.getByRole("dialog").getByText("TROLL / SOL", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.locator("#marketTrigger").click();
  await page.getByRole("textbox", { name: "Search markets", exact: true }).fill(String(mint));
  await page.getByRole("button", { name: "Select SECOND", exact: true }).click();
  await expect(margin).toHaveValue("");
  await margin.fill("0.5");
  await page.getByRole("button", { name: "Review long", exact: true }).click();
  await expect(page.getByRole("dialog").getByText("SECOND / SOL", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign with Phantom", exact: true }).click();
  await expect(page.getByRole("cell", { name: "LONG", exact: true })).toBeVisible();
  expect(fixture.signed).toBe(1);
  expect(fixture.sentWire).toBe(fixture.walletWire);
  const keys = Transaction.from(Buffer.from(fixture.sentWire, "base64")).compileMessage().accountKeys;
  expect(keys.map(String)).toContain(String(second.accounts.book));
  expect(keys.map(String)).not.toContain(String(fixture.book));

  await page.locator("#marketTrigger").click();
  await page.getByRole("textbox", { name: "Search markets", exact: true }).fill(DEFAULT_MINT);
  await page.getByRole("button", { name: "Select TROLL", exact: true }).click();
  await expect(page.getByRole("cell", { name: "LONG", exact: true })).toHaveCount(0);
  await expect.poll(async () => (await fixture.state()).trades.length).toBe(0);
});
