const { test, expect } = require("@playwright/test");
const { createTerminalFixture, attachTerminal } = require("../support/terminal.cjs");
const path = require("node:path");

const dialog = page => page.getByRole("dialog");
const status = page => page.getByRole("status");
const deposit = page => page.getByLabel("Deposit amount in SOL");
const withdraw = page => page.getByLabel("Withdraw amount in SOL");

function capture(page, name) {
  const directory = process.env.DARDO_GATE5C_CAPTURE_DIR;
  if (!directory) return;
  const { width, height } = page.viewportSize();
  return page.screenshot({ path: path.join(directory, `${name}-${width}x${height}.png`), animations: "disabled" });
}

async function openVaults(page, fixture, name = "Phantom") {
  await attachTerminal(page, fixture);
  await page.goto("/#vaults");
  await expect(deposit(page)).toBeVisible();
  await page.locator("#connect").click();
  await dialog(page).getByRole("button", { name, exact: true }).click();
  await expect(page.locator("#connect")).toHaveAttribute("aria-label",new RegExp(name));
}

async function reviewDeposit(page, value = "0.05") {
  await deposit(page).fill(value);
  await page.getByRole("button", { name: "Deposit liquidity", exact: true }).click();
  await expect(dialog(page).getByRole("heading", { name: "Deposit liquidity" })).toBeVisible();
}

function sign(page, name = "Phantom") {
  return dialog(page).getByRole("button", { name: `Sign with ${name}` }).click();
}

async function inViewport(page, element) {
  expect(await element.evaluate(node => {
    const r = node.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
  })).toBe(true);
}

test("custody review survives a human delay and exposes the lifecycle while Vaults is scrolled", async ({ page }) => {
  const fixture = await createTerminalFixture();
  await page.setViewportSize({ width: 390, height: 640 });
  await openVaults(page, fixture);
  await page.evaluate(() => scrollTo(0, 320));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
  await reviewDeposit(page);
  await expect(dialog(page)).toContainText("Review expires at slot");
  await expect(dialog(page)).toContainText("50000000");
  fixture.advanceSlots(40);
  const scrolled = await page.evaluate(() => scrollY);
  expect(scrolled).toBeGreaterThan(100);

  let releaseSimulation;
  fixture.beforeRpc = request => {
    if (request.method !== "simulateTransaction" || request.params[1].sigVerify || releaseSimulation) return;
    return new Promise(resolve => { releaseSimulation = resolve; });
  };
  await page.evaluate(() => { window.terminalTest.holdSign = true; });
  await sign(page);
  await expect(dialog(page).getByRole("status")).toContainText("Simulating transaction before requesting a signature");
  expect(fixture.signed).toBe(0);
  await inViewport(page, status(page));
  releaseSimulation();
  await expect(status(page)).toContainText("Waiting for Phantom");
  await inViewport(page, status(page));
  await capture(page, "wallet-waiting");
  await expect.poll(() => page.evaluate(() => typeof window.terminalTest.release)).toBe("function");
  expect(fixture.signed).toBe(1);
  fixture.maskReceipt = true;
  await page.evaluate(() => {
    window.terminalTest.holdSign = false;
    window.terminalTest.release();
  });
  await expect(status(page)).toContainText("Confirming Devnet transaction");
  await inViewport(page, status(page));
  let releaseReconciliation;
  fixture.beforeRpc = request => {
    if (request.method !== "getAccountInfo" || releaseReconciliation) return;
    return new Promise(resolve => { releaseReconciliation = resolve; });
  };
  fixture.maskReceipt = false;
  await expect(status(page)).toContainText("Reconciling the transaction");
  await inViewport(page, status(page));
  await expect.poll(() => typeof releaseReconciliation).toBe("function");
  releaseReconciliation();
  await expect(status(page)).toContainText("Confirmed on Devnet");
  await inViewport(page, status(page));
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(100);
  expect((await fixture.state()).lpShares).toBe(50_000_000n);

  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await withdraw(page).fill("0.01");
  await page.getByRole("button", { name: "Withdraw liquidity", exact: true }).click();
  await expect(dialog(page).getByRole("heading", { name: "Withdraw liquidity" })).toBeVisible();
  fixture.advanceSlots(40);
  await sign(page);
  await expect(status(page)).toContainText("Confirmed on Devnet");
  expect((await fixture.state()).lpShares).toBe(40_000_000n);
  expect(fixture.sent).toBe(2);
});

test("expired custody, changed shares, changed lock and changed owner require new consent", async ({ page }) => {
  const fixture = await createTerminalFixture();
  await page.setViewportSize({ width: 1440, height: 900 });
  await openVaults(page, fixture, "Solflare");
  await reviewDeposit(page);
  fixture.advanceSlots(301);
  await sign(page, "Solflare");
  await expect(dialog(page).getByRole("status")).toContainText("The custody review expired");
  await inViewport(page, status(page));
  await capture(page, "custody-expiry");
  expect(fixture.signed).toBe(0);
  await dialog(page).getByRole("button", { name: "Review again", exact: true }).click();
  await expect(dialog(page).getByRole("button", { name: "Sign with Solflare" })).toBeEnabled();
  expect(fixture.signed).toBe(0);

  await fixture.updateBook({ totalShares: 160_000_000_000n });
  await sign(page, "Solflare");
  await expect(dialog(page).getByRole("status")).toContainText("Account or quote changed");
  expect(fixture.signed).toBe(0);
  await dialog(page).getByRole("button", { name: "Review again", exact: true }).click();
  await expect(dialog(page).getByRole("button", { name: "Sign with Solflare" })).toBeEnabled();
  await fixture.updateBook({ reserved: 1n });
  await sign(page, "Solflare");
  await expect(dialog(page).getByRole("status")).toContainText("locked while positions are open");
  expect(fixture.signed).toBe(0);
  await fixture.updateBook({ reserved: 0n });
  await dialog(page).getByRole("button", { name: "Review again", exact: true }).click();
  await expect(dialog(page).getByRole("button", { name: "Sign with Solflare" })).toBeEnabled();
  await page.evaluate(() => window.terminalTest.connected.Solflare.change());
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator("#connect")).toHaveAttribute("title", fixture.other.publicKey.toBase58());
  expect(fixture.signed).toBe(0);
  expect(fixture.sent).toBe(0);
});

test("lock, account read and simulation failures stay visible in context before any extension call", async ({ page }) => {
  const fixture = await createTerminalFixture();
  await openVaults(page, fixture);
  await reviewDeposit(page);
  await page.evaluate(async address => {
    await new Promise(ready => {
      void navigator.locks.request(`dardo:devnet:${address}`, () => new Promise(resolve => {
        window.releaseReviewLock = resolve;
        ready();
      }));
    });
  }, fixture.owner.publicKey.toBase58());
  await sign(page);
  await expect(dialog(page).getByRole("status")).toContainText("Another tab holds the transaction lock");
  expect(fixture.signed).toBe(0);
  await page.evaluate(() => window.releaseReviewLock());
  await dialog(page).getByRole("button", { name: "Review again", exact: true }).click();
  await expect(dialog(page).getByRole("button", { name: "Sign with Phantom" })).toBeEnabled();

  fixture.failOwnerRead = true;
  await sign(page);
  await expect(dialog(page).getByRole("status")).toContainText("Could not read the current owner account");
  await expect(status(page)).not.toContainText("Test RPC private diagnostic");
  expect(fixture.signed).toBe(0);
  fixture.failOwnerRead = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await dialog(page).getByRole("button", { name: "Review again", exact: true }).click();
  await expect(dialog(page).getByRole("button", { name: "Sign with Phantom" })).toBeEnabled();

  fixture.failUnsignedSimulation = true;
  await sign(page);
  await expect(dialog(page).getByRole("status")).toContainText("Devnet simulation rejected");
  await inViewport(page, status(page));
  expect(fixture.signed).toBe(0);
  expect(fixture.sent).toBe(0);
});

test("trade consent expiry and the immutable signed deadline fail closed", async ({ page }) => {
  const fixture = await createTerminalFixture();
  await fixture.initializeMargin(1_000_000_000n);
  await openVaults(page, fixture);
  await page.getByRole("navigation").getByRole("button", { name: "Trade" }).click();
  await page.getByLabel("Margin in SOL", { exact: true }).fill("0.1");
  await page.getByRole("button", { name: "Open Long" }).click();
  await expect(dialog(page)).toContainText("128 slots");
  // Advance only the monotonic consent clock, not the bank clock, to
  // reproduce a user leaving the economic review open for >60 seconds.
  await page.evaluate(() => {
    const originalNow = performance.now.bind(performance);
    Object.defineProperty(performance, "now", { configurable: true, value: () => originalNow() + 61_000 });
  });
  await sign(page);
  await expect(status(page)).toContainText("The trade review expired");
  expect(fixture.signed).toBe(0);
  await dialog(page).getByRole("button", { name: "Review again" }).click();
  await expect(dialog(page).getByRole("button", { name: "Sign with Phantom" })).toBeEnabled();
  fixture.advanceOnSign = 129;
  await sign(page);
  await expect(status(page)).toContainText("The quote expired");
  expect(fixture.signed).toBe(1);
  expect(fixture.sent).toBe(0);
});

for (const [width, height] of [[1440, 620], [390, 640]]) {
  test(`live header stays pinned and wallet chooser fits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const fixture = await createTerminalFixture();
    await attachTerminal(page, fixture);
    await page.goto("/");
    const header = page.locator("header");
    const nav = page.getByRole("navigation");
    for (const [label, target] of [["Dardo home", "landing"], ["Trade", "trade"], ["Markets", "markets"], ["Vaults", "vaults"], ["How it works", "risk"]]) {
      if (target === "landing") await header.getByRole("link", { name: label }).click();
      else await nav.getByRole("button", { name: label, exact: true }).click();
      await expect(page.locator(`#${target}.show`)).toBeVisible();
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
      const canScroll = await page.evaluate(() => document.documentElement.scrollHeight > innerHeight);
      await page.evaluate(() => scrollTo(0, 360));
      if (canScroll) await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
      expect((await header.boundingBox()).y).toBe(0);
      if (target !== "landing") await expect(nav.getByRole("button", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
    }
    await page.locator("#connect").click();
    await expect(dialog(page)).toHaveAccessibleName("Connect wallet");
    await expect(dialog(page).getByText("Devnet", { exact: true })).toBeVisible();
    for (const name of ["Phantom", "Solflare"]) {
      const option = dialog(page).getByRole("button", { name, exact: true });
      await expect(option).toBeEnabled();
      await expect(option.locator("img")).toHaveAttribute("src", `/r07/wallet-${name.toLowerCase()}.svg`);
      await expect(option.locator(".wallet-chevron")).toBeVisible();
    }
    await inViewport(page, dialog(page));
    await dialog(page).getByRole("button", { name: "Phantom", exact: true }).click();
    await page.locator("#connect").click();
    await page.getByRole("region",{name:"Wallet account"}).getByRole("button",{name:"Switch wallet",exact:true}).click();
    await expect(dialog(page).getByRole("button", { name: "Phantom", exact: true })).toBeDisabled();
    await expect(dialog(page).getByRole("button", { name: "Solflare", exact: true })).toBeEnabled();
    await expect(dialog(page).getByRole("button", { name: "Disconnect Phantom" })).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(page.locator("#connect")).toBeFocused();
  });
}

for (const [width, height] of [[1440, 900], [390, 844]]) {
  test(`Vaults inputs and wallet chooser at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const fixture = await createTerminalFixture();
    await attachTerminal(page, fixture);
    await page.goto("/#vaults");
    await expect(deposit(page)).toBeVisible();
    for (const [mode, input] of [["Deposit", deposit(page)], ["Withdraw", withdraw(page)]]) {
      await page.getByRole("button", { name: mode, exact: true }).click();
      const field = input.locator("..");
      await expect(field.getByText("SOL", { exact: true })).toBeVisible();
      await expect(field).toHaveCSS("border-top-width", "1px");
      await expect(field).toHaveCSS("border-top-left-radius", "6px");
      expect(await input.inputValue()).toBe("");
    }
    await withdraw(page).scrollIntoViewIfNeeded();
    await inViewport(page, withdraw(page));
    await capture(page, "vault-empty");
    await page.getByRole("button", { name: "Deposit", exact: true }).click();
    await page.locator("#connect").click();
    await expect(dialog(page)).toHaveAccessibleName("Connect wallet");
    await expect(dialog(page).locator("img").first()).toBeVisible();
    await expect.poll(() => dialog(page).locator("img").evaluateAll(icons => icons.every(icon => icon.complete && icon.naturalWidth > 0))).toBe(true);
    await capture(page, "wallet-chooser");
    await dialog(page).getByRole("button", { name: "Phantom", exact: true }).click();
    await expect(page.locator("#connect")).toHaveAttribute("aria-label",new RegExp("Phantom"));
    await deposit(page).fill("0.05");
    await expect(page.getByRole("button", { name: "Deposit liquidity", exact: true })).toBeEnabled();
    await expect(deposit(page).locator("..")).toHaveCSS("border-top-color", "rgb(84, 115, 101)");
    await inViewport(page, deposit(page));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await capture(page, "vault-input");
  });
}
