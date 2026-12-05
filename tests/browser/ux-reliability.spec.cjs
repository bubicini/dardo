const { test, expect } = require("@playwright/test");
const path = require("node:path");
const { createTerminalFixture, attachTerminal } = require("../support/terminal.cjs");

const dialog = page => page.getByRole("dialog");
const nav = page => page.getByRole("navigation", { name: "Main navigation" });
const connection = page => page.getByRole("region", { name: "Devnet connection" });
const toast = page => page.locator(".transaction-notice");
const wake = page => page.evaluate(() => window.dispatchEvent(new Event("online")));

async function choose(page, wallet) {
  await page.locator("#connect").click();
  const account = page.getByRole("region", { name: "Wallet account" });
  if (await account.isVisible()) {
    if (wallet.startsWith("Disconnect ")) { await account.getByRole("button", { name: "Disconnect", exact: true }).click(); return; }
    await account.getByRole("button", { name: "Switch wallet" }).click();
  }
  await dialog(page).getByRole("button", { name: wallet, exact: true }).click();
}

async function review(page, label) {
  await page.getByRole("button", { name: label, exact: true }).click();
  await expect(dialog(page).getByRole("button", { name: /^Sign with / })).toBeEnabled();
}

async function sign(page) {
  await dialog(page).getByRole("button", { name: /^Sign with / }).click();
  await expect(toast(page)).toContainText("Confirmed on Devnet.", { timeout: 12_000 });
}

async function layout(page, name) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (await dialog(page).isVisible()) {
    expect(await dialog(page).evaluate(el => {
      const rect = el.getBoundingClientRect();
      return el.scrollHeight <= el.clientHeight + 1 && rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight;
    })).toBe(true);
  }
  const dir = process.env.DARDO_UX_CAPTURE_DIR;
  if (dir) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(dir, `${name}-${page.viewportSize().width}.png`), animations: "disabled" });
  }
}

for (const [width, height, wallet] of [[1440, 900, "Phantom"], [390, 844, "Solflare"]]) {
  test(`${wallet} sees compact consent and recovers an open position at ${width}px`, async ({ page }) => {
    test.setTimeout(95_000);
    const fixture = await createTerminalFixture();
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await attachTerminal(page, fixture);
    await page.goto("/#trade");
    await choose(page, wallet);
    const amountInput = page.getByLabel("Margin in SOL", { exact: true });
    await expect(amountInput).toHaveValue("");
    const funding = page.locator("details.account-tools");
    await expect(funding.locator("summary")).toHaveText("Manage margin");
    await expect(funding).not.toHaveAttribute("open", "");
    await funding.locator("summary").click();
    await expect(funding.getByText("Wallet SOL")).toBeVisible();
    await funding.locator("summary").click();
    await expect(amountInput).toHaveAttribute("placeholder", "0.00");
    await expect(amountInput.locator("..")).toHaveCSS("border-top-width", "1px");
    await expect(amountInput.locator("..")).toHaveCSS("border-top-style", "solid");
    await amountInput.fill("0.5");
    const leverage = page.getByRole("slider", { name: "Leverage" });
    await leverage.press("Home");
    await leverage.press("ArrowRight");
    await review(page, "Open Long");
    await expect(dialog(page)).toHaveAccessibleName("Open LONG · 2×");
    for (const label of ["Margin", "Position size", "Maximum entry · SOL", "Maximum open fee", "Auto funding from wallet", "Maximum network fee", "Maximum total debit"]) {
      await expect(dialog(page).getByText(label, { exact: true })).toBeVisible();
    }
    await expect(dialog(page).getByText("Position account rent")).toBeHidden();
    await expect(dialog(page).getByText("Compute limit")).toBeHidden();
    await expect(dialog(page).getByRole("button", { name: "Switch wallet" })).toHaveCount(0);
    await layout(page, "review-open");
    await dialog(page).locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(dialog(page).getByText("Position account rent")).toBeVisible();
    await expect(dialog(page).getByText("128 slots · max 3 oracle updates")).toBeVisible();
    await page.keyboard.press("Enter");
    await sign(page);
    expect(fixture.signed).toBe(1);
    expect(fixture.sentWire).toBe(fixture.walletWire);
    await expect(page.getByRole("cell", { name: "LONG", exact: true })).toBeVisible();
    await expect(toast(page).getByText("Position opened", { exact: true })).toBeVisible();
    const latest = page.getByRole("link", { name: "Latest receipt ↗", exact: true });
    const href = await toast(page).getByRole("link").getAttribute("href");
    await expect(toast(page).locator(".notice-countdown")).toHaveCSS("height", "2px");
    await expect(latest).toHaveAttribute("href", href);
    if (width === 1440) {
      // Exercise the actual notification timer, not a mocked success state.
      await toast(page).hover();
      const bar = toast(page).locator(".notice-countdown > span");
      await expect.poll(() => bar.evaluate(el => el.getAnimations()[0]?.playState)).toBe("paused");
      const held = await bar.evaluate(el => el.getAnimations()[0].currentTime);
      await page.waitForTimeout(10_500);
      expect(await bar.evaluate(el => el.getAnimations()[0].currentTime)).toBe(held);
      await expect(toast(page)).toBeVisible();
      // Opening the receipt retains DOM focus in some browsers; it must not
      // keep the countdown paused after the pointer leaves or the tab returns.
      await page.context().route("https://explorer.solana.com/**", route => route.fulfill({ body: "Receipt", contentType: "text/plain" }));
      const popupReady = page.waitForEvent("popup");
      await toast(page).getByRole("link").click();
      const popup = await popupReady;
      await popup.close();
      await page.bringToFront();
      await page.mouse.move(2, 2);
      await expect(toast(page)).toHaveCount(0, { timeout: 12_000 });
    } else {
      await toast(page).getByRole("button", { name: "Dismiss notification" }).click();
      await expect(toast(page)).toHaveCount(0);
    }
    await expect(latest).toHaveAttribute("href", href);

    fixture.failOwnerRead = true;
    await wake(page);
    await expect(connection(page)).toContainText("Stale data · Reconnecting");
    await expect(connection(page).locator("time")).toContainText("Last verified");
    await expect(page.getByRole("cell", { name: "LONG", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Review close", exact: true })).toBeDisabled();
    await expect(page.locator("#submit")).toBeDisabled();
    await expect(page.getByText("No open positions", { exact: true })).toHaveCount(0);
    await page.getByRole("cell", { name: "LONG", exact: true }).scrollIntoViewIfNeeded();
    await layout(page, "stale-position");
    await nav(page).getByRole("button", { name: "Vaults", exact: true }).click();
    await expect(connection(page)).toBeVisible();
    await page.getByLabel("Deposit amount in SOL").fill("1");
    await expect(page.getByRole("button", { name: "Deposit liquidity", exact: true })).toBeDisabled();
    await nav(page).getByRole("button", { name: "Trade", exact: true }).click();

    fixture.failOwnerRead = false;
    await expect(connection(page)).toHaveCount(0, { timeout: 12_000 });
    fixture.failNextOwnerSnapshots = 1;
    await review(page, "Review close");
    expect(fixture.failNextOwnerSnapshots).toBe(0);
    expect(fixture.sent).toBe(1);
    await expect(dialog(page)).toHaveAccessibleName("Close LONG · 2×");
    await expect(dialog(page).getByText("Minimum payout", { exact: true })).toBeVisible();
    await layout(page, "review-close");
    await sign(page);
    expect(fixture.sent).toBe(2);
    expect((await fixture.state()).trades).toHaveLength(0);
    await expect(toast(page).getByText("Position closed", { exact: true })).toBeVisible();
    const closeHref = await toast(page).getByRole("link").getAttribute("href");
    await expect(latest).toHaveAttribute("href", closeHref);
    await toast(page).getByRole("button", { name: "Dismiss notification" }).click();
    await expect(toast(page)).toHaveCount(0);
    await expect(latest).toHaveAttribute("href", closeHref);
    await page.getByRole("button", { name: "History", exact: true }).click();
    const closedHistory = page.locator(".closed-history");
    await expect(closedHistory.getByText("LONG · 2×", { exact: true })).toBeVisible();
    await expect(closedHistory.getByText("−0.0012 SOL", { exact: true })).toBeVisible();
    await expect(closedHistory.getByText("−0.24%", { exact: true })).toBeVisible();
    await expect(closedHistory.getByRole("link", { name: "Open receipt" })).toHaveCount(1);
    await expect(closedHistory.getByRole("link", { name: "Close receipt" })).toHaveCount(1);
    await page.reload();
    await choose(page, wallet);
    await page.getByRole("button", { name: "History", exact: true }).click();
    await expect(closedHistory.getByText("LONG · 2×", { exact: true })).toBeVisible();
    await expect(closedHistory.getByText("−0.0012 SOL", { exact: true })).toBeVisible();
    await expect(closedHistory.getByText("−0.24%", { exact: true })).toBeVisible();
    await expect(closedHistory.getByRole("link", { name: "Open receipt" })).toHaveCount(1);
    await expect(closedHistory.getByRole("link", { name: "Close receipt" })).toHaveCount(1);
    await nav(page).getByRole("button", { name: "Vaults", exact: true }).click();
    await layout(page, "vaults");
  });
}

test("a post-sign RPC outage is diagnosed without sending and a wallet epoch drops the previous position and history", async ({ page }) => {
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture);
  await page.goto("/?rpc-metrics=1#trade");
  await choose(page, "Solflare");
  await page.getByLabel("Margin in SOL", { exact: true }).fill("0.5");
  await review(page, "Open Long");
  await sign(page);
  await review(page, "Review close");
  fixture.failAfterSign = true;
  await dialog(page).getByRole("button", { name: "Sign with Solflare" }).click();
  await expect(toast(page)).toContainText("Could not verify the signed transaction");
  await expect(connection(page)).toContainText("Stale data");
  await expect(page.getByRole("cell", { name: "LONG", exact: true })).toBeVisible();
  await expect.poll(() => fixture.diagnostics).toContainEqual({ stage: "signed-owner", reason: "rpc-unavailable", elapsedMs: expect.any(Number) });
  expect(fixture.sent).toBe(1);
  expect((await fixture.state()).trades).toHaveLength(1);

  await page.evaluate(() => window.terminalTest.connected.Solflare.change());
  await expect(page.locator("#connect")).toHaveAttribute("title", fixture.other.publicKey.toBase58());
  await expect(page.getByText("Positions not verified")).toBeVisible();
  await expect(page.getByRole("cell", { name: "LONG", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByRole("link", { name: "Receipt ↗", exact: true })).toHaveCount(0);
  fixture.failAfterSign = false;
  fixture.failOwnerRead = false;
  await wake(page);
  await page.getByRole("button", { name: /^Positions/ }).click();
  await expect(page.getByText("No open positions", { exact: true })).toBeVisible();
  expect(fixture.sent).toBe(1);
});

test("a stalled disconnect clears the session and its late result cannot replace the next wallet", async ({ page }) => {
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture);
  await page.goto("/#trade");
  await choose(page, "Phantom");
  await expect(page.locator("#connect")).toContainText("Phantom");
  await page.evaluate(() => { window.terminalTest.holdDisconnect = true; });
  await choose(page, "Disconnect Phantom");
  await expect(toast(page)).toContainText("Disconnect timed out", { timeout: 11_000 });
  await choose(page, "Solflare");
  await expect(page.locator("#connect")).toContainText("Solflare");
  await page.evaluate(() => window.terminalTest.releaseDisconnect());
  await expect(page.locator("#connect")).toContainText("Solflare");
  expect(fixture.signed).toBe(0);
});

test("LP SOL presets use integer shares and MAX withdraws the exact remainder", async ({ page }) => {
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture);
  await page.goto("/#vaults");
  await choose(page, "Phantom");
  await page.getByLabel("Deposit amount in SOL").fill("0.05");
  await review(page, "Deposit liquidity");
  await sign(page);
  await fixture.updateBook({ lpCapital: 64_040_000_003n });
  await wake(page);
  await expect(page.getByText("0.04 SOL", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await page.getByRole("button", { name: "25%", exact: true }).click();
  await expect(page.getByLabel("Withdraw amount in SOL")).toHaveValue("0.01");
  await review(page, "Withdraw liquidity");
  await expect(dialog(page).getByText("0.01 SOL", { exact: true })).toBeVisible();
  await dialog(page).locator("summary").click();
  await expect(dialog(page).getByText("12500000", { exact: true })).toBeVisible();
  await sign(page);
  expect((await fixture.state()).lpShares).toBe(37_500_000n);
  await page.getByRole("button", { name: "MAX", exact: true }).click();
  await review(page, "Withdraw liquidity");
  await dialog(page).locator("summary").click();
  await expect(dialog(page).getByText("37500000", { exact: true })).toBeVisible();
  await sign(page);
  expect((await fixture.state()).lpShares).toBe(0n);
});

test("connected wallet disclosure shows verified balance, scoped address and direct disconnect", async ({ page }) => {
  const fixture = await createTerminalFixture();
  await page.setViewportSize({width:390,height:844});
  await attachTerminal(page, fixture);
  await page.goto("/#trade");
  await choose(page,"Solflare");
  const button = page.locator("#connect"), panel=page.getByRole("region",{name:"Wallet account"});
  await expect(button.locator(".wallet-account-balance")).not.toHaveText("— SOL");
  const address=await button.getAttribute("title");
  const balance=(await fixture.state()).walletSol;
  await button.click();
  await expect(panel).toBeVisible();
  await expect(panel.locator(".wallet-account-address")).toHaveText(address.slice(0,4)+"…"+address.slice(-4));
  const whole=balance/1000000000n, fraction=(balance%1000000000n).toString().padStart(9,"0").replace(/0+$/,"");
  await expect(panel.locator(".wallet-account-exact")).toHaveText(whole+(fraction?"."+fraction:"")+" SOL");
  await layout(page,"wallet-account");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(button).toBeFocused();
  await button.click();
  await page.getByRole("navigation",{name:"Main navigation"}).getByRole("button",{name:"Trade",exact:true}).click();
  await expect(panel).toHaveCount(0);
  await button.click();
  await panel.getByRole("button",{name:"Disconnect",exact:true}).click();
  await expect(button).toHaveText("Connect wallet");
  await expect(panel).toHaveCount(0);
  await expect(page.locator(".wallet-account-balance")).toHaveCount(0);
  expect(fixture.signed).toBe(0);
});
