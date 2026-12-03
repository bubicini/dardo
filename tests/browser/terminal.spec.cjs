const { test, expect } = require("@playwright/test");
const { createTerminalFixture, attachTerminal } = require("../support/terminal.cjs");

async function connect(page) {
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await expect(page.getByRole("button", { name: "Disconnect wallet" })).toBeVisible();
  await expect(page.locator("#submit")).toContainText(/Set up margin|Minimum margin/);
}

async function review(page, name) {
  await page.getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Sign with Phantom" }) });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Network fee")).toBeVisible();
  return dialog;
}

async function sign(page, dialog) {
  await dialog.getByRole("button", { name: "Sign with Phantom" }).click();
  await expect(page.getByRole("link", { name: "View confirmed transaction ↗" }).first()).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Confirmed on Devnet.");
}

test("R07 owner signatures reconcile both sides, native SOL, LP shares and a revoked session in LiteSVM", async ({ page }) => {
  test.setTimeout(120_000);
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/#trade");
  await expect(page.locator("#marketTitle")).toHaveText("TROLL / SOL");
  await expect(page.getByText("Historical candles unavailable")).toBeVisible();
  await connect(page);

  const marginTools = page.locator(".ticket").getByText("Margin & session", { exact: true });
  await marginTools.click();
  await sign(page, await review(page, "Initialize margin"));
  await expect(page.getByRole("button", { name: "Deposit margin" })).toBeVisible();
  const initialized = await fixture.state();
  expect(initialized.margin.free).toBe(0n);

  await page.getByLabel("Margin amount in SOL").fill("2");
  await sign(page, await review(page, "Deposit margin"));
  const funded = await fixture.state();
  expect(funded.margin.free).toBe(2_000_000_000n);
  expect(initialized.walletSol - funded.walletSol).toBe(2_000_005_000n);
  expect(fixture.vaultBalances().margin).toBe(2_000_000_000n);
  const market = page.getByRole("navigation", { name: "Main navigation" });

  await market.getByRole("button", { name: "Vaults" }).click();
  await page.getByLabel("Deposit amount in SOL").fill("1");
  const liquidity = await review(page, "Deposit liquidity");
  await expect(liquidity.getByText("1000000000", { exact: true })).toBeVisible();
  await sign(page, liquidity);
  expect((await fixture.state()).lpShares).toBe(1_000_000_000n);

  await market.getByRole("button", { name: "Trade" }).click();
  const margin = page.getByLabel("Margin in SOL", { exact: true });
  await margin.fill("2");
  await expect(page.locator("#submit")).toHaveText("Insufficient free margin");
  const sendsBefore = fixture.sent;
  await page.locator("#submit").click({ force: true });
  expect(fixture.sent).toBe(sendsBefore);

  for (const side of ["Long", "Short"]) {
    await page.getByRole("button", { name: side, exact: true }).click();
    await margin.fill("0.5");
    await expect(page.locator("#limitText")).toHaveText("10× max");
    const trade = await review(page, `Review ${side.toLowerCase()}`);
    await expect(trade.getByText("0.0003 SOL", { exact: true }).first()).toBeVisible();
    await sign(page, trade);
    let state = await fixture.state();
    expect(state.trades).toHaveLength(1);
    expect(state.trades[0].side).toBe(side.toLowerCase());
    expect(state.margin.locked).toBe(500_000_000n);
    expect(state.reserved).toBe(2_000_000_000n);
    await expect(page.getByRole("cell", { name: side.toUpperCase(), exact: true })).toBeVisible();

    await market.getByRole("button", { name: "Vaults" }).click();
    await page.getByLabel("Shares to withdraw").fill("1000000000");
    await expect(page.getByRole("button", { name: "Withdraw liquidity" })).toBeDisabled();
    await market.getByRole("button", { name: "Trade" }).click();
    await sign(page, await review(page, "Review close"));
    state = await fixture.state();
    expect(state.reserved).toBe(0n);
    expect(state.margin.locked).toBe(0n);
    expect(state.trades).toHaveLength(0);
  }
  expect((await fixture.state()).margin.free).toBe(1_998_800_000n);
  await page.getByLabel("Margin amount in SOL").fill("1.9988");
  await sign(page, await review(page, "Withdraw margin"));
  expect((await fixture.state()).margin.free).toBe(0n);

  await market.getByRole("button", { name: "Vaults" }).click();
  await sign(page, await review(page, "Withdraw liquidity"));
  const flat = await fixture.state();
  expect(flat.lpShares).toBe(0n);
  // The 0.0012 SOL in open and close fees accrued to the protocol fee vault.
  expect(flat.capital).toBe(80_000_000_000n);
  expect(fixture.vaultBalances()).toEqual({ lp: flat.capital, margin: 0n, fees: 1_200_000n });

  await fixture.authorizeSession();
  await market.getByRole("button", { name: "Trade" }).click();
  await sign(page, await review(page, "Revoke session"));
  expect((await fixture.state()).session.active).toBe(false);
  expect((await fixture.state()).session.generation).toBe(2n);
  await page.getByRole("button", { name: "Disconnect wallet" }).click();
  await expect(page.getByText("Connect a wallet to view positions")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the live route fails closed on wrong cluster, declined signature, account change, stale quote and pending duplicates", async ({ page }) => {
  test.setTimeout(100_000);
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture);
  await page.goto("/#trade");
  await expect(page.locator("#marketTitle")).toHaveText("TROLL / SOL");
  fixture.wrongGenesis = true;
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await expect(page.getByRole("status")).toContainText("not connected to Solana Devnet");
  fixture.wrongGenesis = false;
  await connect(page);
  await page.locator(".ticket").getByText("Margin & session", { exact: true }).click();

  const initialization = await review(page, "Initialize margin");
  await page.evaluate(() => { window.terminalTest.reject = true; });
  await initialization.getByRole("button", { name: "Sign with Phantom" }).click();
  await expect(page.getByRole("status")).toContainText("declined");
  expect(fixture.sent).toBe(0);
  expect((await fixture.state()).margin).toBeNull();

  await page.evaluate(() => { window.terminalTest.changeOnSign = true; });
  await (await review(page, "Initialize margin")).getByRole("button", { name: "Sign with Phantom" }).click();
  await expect(page.getByRole("button", { name: "Disconnect wallet" })).toHaveAttribute("title", fixture.other.publicKey.toBase58());
  expect(fixture.sent).toBe(0);
  await page.evaluate(() => {
    window.terminalTest.changeOnSign = false;
    window.terminalTest.change();
  });
  await expect(page.getByRole("button", { name: "Disconnect wallet" })).toHaveAttribute("title", fixture.owner.publicKey.toBase58());
  await page.locator(".ticket").getByText("Margin & session", { exact: true }).click();

  fixture.maskReceipt = true;
  fixture.ambiguousSend = true;
  const dialog = await review(page, "Initialize margin");
  const signButton = dialog.getByRole("button", { name: "Sign with Phantom" });
  await signButton.evaluate(el => { el.click(); el.click(); });
  await expect(page.getByRole("status")).toContainText("Submission status is uncertain");
  expect(fixture.sent).toBe(1);
  await expect(page.getByRole("button", { name: "Initialize margin" })).toBeDisabled();
  fixture.maskReceipt = false;
  await expect(page.getByRole("status")).toContainText("Confirmed on Devnet.");
  await page.getByLabel("Margin amount in SOL").fill("20");
  await sign(page, await review(page, "Deposit margin"));

  await page.getByLabel("Margin in SOL", { exact: true }).fill("9");
  await expect(page.locator("#submit")).toHaveText("Market risk limit");
  await expect(page.locator("#submit")).toBeDisabled();
  await page.getByLabel("Margin in SOL", { exact: true }).fill("0.5");
  fixture.publishOnSign = true;
  const stale = await review(page, "Review long");
  await stale.getByRole("button", { name: "Sign with Phantom" }).click();
  await expect(page.getByRole("status")).toContainText("price sequence does not match");
  expect(fixture.sent).toBe(2);
  expect((await fixture.state()).trades).toHaveLength(0);
});

test("the main terminal and the sample-only preview stay separate at three viewport sizes", async ({ page }) => {
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#trade");
    await expect(page.locator("#marketTitle")).toHaveText("TROLL / SOL");
    await expect(page.getByText("Historical candles unavailable")).toBeVisible();
    await expect(page.getByText("Sample data", { exact: true })).toHaveCount(0);
    await expect(page.locator("#chart")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole("button", { name: "Vaults", exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.goto("/preview#trade");
  await expect(page.getByText("Sample data", { exact: true })).toBeVisible();
  await expect(page.locator("#marketTitle")).toHaveText("BONK / SOL");
  await expect(page.locator("#chart")).toBeVisible();
  expect(fixture.signed).toBe(0);
  expect(errors).toEqual([]);
});
