const { test, expect } = require("@playwright/test");
const { setTimeout: sleep } = require("node:timers/promises");
const { Transaction } = require("@solana/web3.js");
const { createTerminalFixture, attachTerminal } = require("../support/terminal.cjs");

async function review(page, name) {
  await page.getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: /^Sign with / }) });
  await expect(dialog).toBeVisible();
  return dialog;
}

for (const walletName of ["Phantom", "Solflare"]) {
  test(walletName + " refreshes a slow review, signs once and opens/closes under real wallet delay", async ({ page }) => {
    test.setTimeout(120_000);
    const fixture = await createTerminalFixture();
    const { dardoInstructions } = await import("../../packages/sdk/instructions.ts");
    const sdk = dardoInstructions({ connection: fixture.connection });
    if (walletName === "Solflare") await fixture.initializeMargin(100_000_000n);
    await attachTerminal(page, fixture);
    await page.goto("/?rpc-metrics=1#trade");
    await page.locator("#connect").click();
    await page.getByRole("dialog", { name: "Connect wallet" }).getByRole("button", { name: walletName, exact: true }).click();
    await expect(page.locator("#connect")).toHaveAttribute("aria-label",new RegExp(walletName));
    const side = walletName === "Phantom" ? "Long" : "Short";
    await page.getByRole("button", { name: side, exact: true }).click();
    await page.getByLabel("Margin in SOL", { exact: true }).fill("0.5");

    // The previous implementation had 32 slots and +3 sequence from the
    // initial review. Deliberately exceed both while the modal is open.
    async function delayReview() {
      for (const slots of [12, 25, 15, 22]) {
        fixture.advanceSlots(slots);
        await fixture.publish();
      }
    }
    function signedIntent() {
      const tx = Transaction.from(Buffer.from(fixture.walletWire, "base64"));
      return sdk.program.coder.instruction.decode(tx.instructions.filter(ix => ix.programId.equals(sdk.program.programId)).at(-1).data);
    }
    async function approveWithDelay(dialog) {
      await expect(dialog.getByText("60 seconds", { exact: true })).toBeHidden();
      await dialog.locator("summary").click();
      await expect(dialog.getByText("60 seconds", { exact: true })).toBeVisible();
      await dialog.locator("summary").click();
      const before = await fixture.state();
      const signed = fixture.signed, sent = fixture.sent;
      await delayReview();
      const fresh = await fixture.state();
      expect(fresh.slot - before.slot).toBe(74n);
      expect(fresh.oracle.sequence - before.oracle.sequence).toBe(4n);
      // Each scoped RPC also has modest transport latency. During the signed
      // simulation another observation is published, not just during signing.
      let publishedDuringSignedSimulation = false;
      fixture.beforeRpc = async ({ method, params }) => {
        await sleep(100);
        if (method === "simulateTransaction" && params[1].sigVerify && !publishedDuringSignedSimulation) {
          publishedDuringSignedSimulation = true;
          fixture.advanceSlots(20);
          await fixture.publish();
        }
      };
      await page.evaluate(() => { window.terminalTest.holdSign = true; window.terminalTest.release = undefined; });
      await dialog.getByRole("button", { name: /^Sign with / }).click();
      await expect.poll(() => page.evaluate(() => typeof window.terminalTest.release), { timeout: 15_000 }).toBe("function");
      expect(fixture.signed - signed).toBe(1);
      const ix = signedIntent();
      expect(BigInt(ix.data.intent.sequence.toString())).toBe(fresh.oracle.sequence);
      expect(BigInt(ix.data.intent.expiresAtSlot.toString())).toBe(fresh.slot + 128n);
      // Actual eight-second wallet pause, with fast-slot clock and normal
      // five-second oracle cadence. Old 32-slot deadline fails here alone.
      await sleep(5000);
      fixture.advanceSlots(25);
      await fixture.publish();
      await sleep(3000);
      fixture.advanceSlots(15);
      await page.evaluate(() => {
        window.terminalTest.holdSign = false;
        window.terminalTest.release();
      });
      await expect(page.getByRole("status")).toContainText("Confirmed on Devnet.", { timeout: 20_000 });
      fixture.beforeRpc = undefined;
      expect(publishedDuringSignedSimulation).toBe(true);
      expect(fixture.sent - sent).toBe(1);
      expect(fixture.sentWire).toBe(fixture.walletWire);
      return ix;
    }
    const open = await approveWithDelay(await review(page, "Review " + side.toLowerCase()));
    expect(open.name).toBe("openPosition");
    expect(BigInt(open.data.intent.limitPrice.toString())).toBe(1_000_000_000_000n);
    expect(BigInt(open.data.intent.maxOpenFee.toString())).toBe(300_000n);
    const opened = await fixture.state();
    expect(opened.trades).toHaveLength(1);
    expect(opened.margin.locked).toBe(500_000_000n);
    const close = await approveWithDelay(await review(page, "Review close"));
    expect(close.name).toBe("closePosition");
    expect(BigInt(close.data.intent.minPayout.toString())).toBe(499_700_000n);
    const flat = await fixture.state();
    expect(flat.trades).toHaveLength(0);
    expect(flat.margin.locked).toBe(0n);
    expect(flat.reserved).toBe(0n);
    expect(fixture.signed).toBe(2);
    expect(fixture.sent).toBe(2);
  });
}

test("a renewed review never silently widens the approved entry limit", async ({ page }) => {
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture);
  await page.goto("/#trade");
  await page.locator("#connect").click();
  await page.getByRole("dialog", { name: "Connect wallet" }).getByRole("button", { name: "Phantom", exact: true }).click();
  await expect(page.locator("#connect")).toHaveAttribute("aria-label",new RegExp("Phantom"));
  await page.getByLabel("Margin in SOL", { exact: true }).fill("0.5");
  const dialog = await review(page, "Open Long");
  for (let i = 0; i < 4; i++) {
    fixture.advanceSlots(20);
    await fixture.publish(1_000_000_000_100n);
  }
  await dialog.getByRole("button", { name: /^Sign with / }).click();
  await expect(page.getByRole("status")).toContainText("entry price is outside the reviewed limit");
  expect(fixture.signed).toBe(0);
  expect(fixture.sent).toBe(0);
  expect((await fixture.state()).trades).toHaveLength(0);
});
