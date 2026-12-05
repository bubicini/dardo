const { test, expect } = require("@playwright/test");
const { createTerminalFixture, attachTerminal } = require("../support/terminal.cjs");

const picker = page => page.getByRole("dialog", { name: "Connect wallet" });
const headerWallet = page => page.locator("#connect");

async function choose(page, name) {
  await headerWallet(page).click();
  const account=page.getByRole("region",{name:"Wallet account"});
  if(await account.isVisible()){
    if(name.startsWith("Disconnect ")){await account.getByRole("button",{name:"Disconnect",exact:true}).click();return;}
    await account.getByRole("button",{name:"Switch wallet",exact:true}).click();
  }
  await picker(page).getByRole("button", { name, exact: true }).click();
}

async function connect(page, name) {
  await choose(page, name);
  await expect(headerWallet(page)).toHaveAttribute("aria-label",new RegExp(name));
  await expect(page.locator("#submit")).toContainText(/Set up margin|Minimum margin/);
}

async function review(page, name) {
  await page.getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: /^Sign with / }) });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Maximum network fee", { exact: true })).toBeVisible();
  return dialog;
}

async function sign(page, dialog) {
  await dialog.getByRole("button", { name: /^Sign with / }).click();
  await expect(page.getByRole("link", { name: "View confirmed transaction ↗" }).first()).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole("status")).toContainText("Confirmed on Devnet.", { timeout: 12_000 });
}

for (const walletName of ["Phantom", "Solflare"]) {
test(`R07 ${walletName} signs both sides, native SOL, LP shares and a revoked session in LiteSVM`, async ({ page }) => {
  test.setTimeout(150_000);
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture);
  fixture.conditionalFee = true;
  async function exercise(label, verifyReview, advanceOracle = false) {
    let approval = await review(page, label);
    if (verifyReview) await verifyReview(approval);
    const sent = fixture.sent;
    await page.evaluate(mutation => { window.terminalTest.mutate = mutation; }, advanceOracle ? "quote-limit" : "data");
    await approval.getByRole("button", { name: `Sign with ${walletName}` }).click();
    await expect(page.getByRole("status")).toContainText("reviewed instruction program, order, data, or accounts changed");
    expect(fixture.sent).toBe(sent);
    await page.evaluate(() => { window.terminalTest.mutate = false; });

    approval = await review(page, label);
    let publishDuringRpc = advanceOracle;
    if (advanceOracle) {
      await fixture.publish();
      fixture.publishOnSign = true;
      fixture.beforeRpc = async ({ method, params }) => {
        const stage = label === "Review close" ? method === "sendTransaction" :
          method === "simulateTransaction" && params[1].sigVerify;
        if (!publishDuringRpc || !stage) return;
        publishDuringRpc = false;
        await fixture.publish();
      };
      if (label === "Open Long" && process.env.DARDO_LIGHTHOUSE_ELF) {
        await page.evaluate(() => { window.terminalTest.mutate = "guard-valid"; });
      }
    }
    await sign(page, approval);
    fixture.beforeRpc = undefined;
    expect(publishDuringRpc).toBe(false);
    await page.evaluate(() => { window.terminalTest.mutate = false; });
    expect(fixture.sent).toBe(sent + 1);
    expect(fixture.sentWire).toBe(fixture.walletWire);
  }
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/#trade");
  await expect(page.locator("#marketTitle")).toHaveText("TROLL / SOL");
  await expect(page.getByText("Historical candles unavailable")).toBeVisible();
  await connect(page, walletName);

  const marginTools = page.locator(".ticket").locator(".account-tools > summary");
  await marginTools.click();
  await exercise("Initialize margin");
  await expect(page.getByRole("button", { name: "Deposit margin" })).toBeVisible();
  const initialized = await fixture.state();
  expect(initialized.margin.free).toBe(0n);

  await page.getByLabel("Margin amount in SOL").fill("2");
  await exercise("Deposit margin");
  await expect(page.getByRole("status")).toContainText("Network fee paid 0.000005 SOL.");
  const funded = await fixture.state();
  expect(funded.margin.free).toBe(2_000_000_000n);
  expect(initialized.walletSol - funded.walletSol).toBe(2_000_005_000n);
  expect(fixture.vaultBalances().margin).toBe(2_000_000_000n);
  const market = page.getByRole("navigation", { name: "Main navigation" });

  await market.getByRole("button", { name: "Vaults" }).click();
  await page.getByLabel("Deposit amount in SOL").fill("1");
  await exercise("Deposit liquidity", async grant => {
    await grant.locator("summary").click();
    await expect(grant.getByText("1000000000", { exact: true })).toBeVisible();
  });
  expect((await fixture.state()).lpShares).toBe(1_000_000_000n);

  await market.getByRole("button", { name: "Trade" }).click();
  const margin = page.getByLabel("Margin in SOL", { exact: true });
  await margin.fill("9");
  await expect(page.locator("#submit")).toHaveText("Market risk limit");
  const sendsBefore = fixture.sent;
  await page.locator("#submit").click({ force: true });
  expect(fixture.sent).toBe(sendsBefore);

  for (const side of ["Long", "Short"]) {
    await page.getByRole("button", { name: side, exact: true }).click();
    await margin.fill("0.5");
    await expect(page.locator("#limitText")).toHaveText("10× max");
    await exercise(`Open ${side}`, quote => expect(quote.getByText("0.0003 SOL", { exact: true }).first()).toBeVisible(), true);
    let state = await fixture.state();
    expect(state.trades).toHaveLength(1);
    expect(state.trades[0].side).toBe(side.toLowerCase());
    expect(state.margin.locked).toBe(500_000_000n);
    expect(state.reserved).toBe(2_000_000_000n);
    await expect(page.getByRole("cell", { name: side.toUpperCase(), exact: true })).toBeVisible();

    await market.getByRole("button", { name: "Vaults" }).click();
    await page.getByRole("button", { name: "Withdraw", exact: true }).click();
    await page.getByLabel("Withdraw amount in SOL").fill("1");
    await expect(page.getByRole("button", { name: "Withdraw liquidity" })).toBeDisabled();
    await market.getByRole("button", { name: "Trade" }).click();
    await exercise("Review close", undefined, true);
    state = await fixture.state();
    expect(state.reserved).toBe(0n);
    expect(state.margin.locked).toBe(0n);
    expect(state.trades).toHaveLength(0);
  }
  expect((await fixture.state()).margin.free).toBe(1_998_800_000n);
  await page.getByLabel("Margin amount in SOL").fill("1.9988");
  await exercise("Withdraw margin");
  expect((await fixture.state()).margin.free).toBe(0n);

  await market.getByRole("button", { name: "Vaults" }).click();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await page.getByLabel("Withdraw amount in SOL").fill("1");
  await exercise("Withdraw liquidity");
  const flat = await fixture.state();
  expect(flat.lpShares).toBe(0n);
  // The 0.0012 SOL in open and close fees accrued to the protocol fee vault.
  expect(flat.capital).toBe(80_000_000_000n);
  expect(fixture.vaultBalances()).toEqual({ lp: flat.capital, margin: 0n, fees: 1_200_000n });

  await fixture.authorizeSession();
  await market.getByRole("button", { name: "Trade" }).click();
  await exercise("Revoke session");
  expect((await fixture.state()).session.active).toBe(false);
  expect((await fixture.state()).session.generation).toBe(2n);
  await choose(page, `Disconnect ${walletName}`);
  expect(await page.evaluate(() => [...new Set(window.terminalTest.signs)])).toEqual([walletName]);
  await expect(page.getByText("Connect a wallet to view positions")).toBeVisible();
  expect(errors).toEqual([]);
  expect(fixture.feeInjected).toBe(0);
  expect(fixture.feeMessages.every(({ units, price, fee }) => units === 180_000 && price === 0 && fee === 5000)).toBe(true);
  const signedRuns = fixture.simulations.filter(sample => sample.signed);
  expect(signedRuns).toHaveLength(10);
  expect(signedRuns.every(sample => sample.units > 0 && sample.units < 180_000 && sample.packetSize <= 1232)).toBe(true);
  console.log(`${walletName} signed CU and packet bytes: ${signedRuns.map(sample => `${sample.units}/${sample.packetSize}`).join(", ")}`);
});

test(`${walletName} opens from new, partially funded and fully funded accounts in one signature`, async ({ page }) => {
  test.setTimeout(105_000);
  const { Transaction } = require("@solana/web3.js");
  const { dardoInstructions } = await import("../../packages/sdk/instructions.ts");
  const { sol } = await import("../../apps/web/app/r07/live/admission.ts");
  const fixture = await createTerminalFixture();
  const { local } = fixture;
  const sdk = dardoInstructions({ connection: fixture.connection });
  await attachTerminal(page, fixture);
  await page.goto("/#trade");
  await expect(page.locator("#submit")).toHaveText("Connect wallet");
  await page.locator("#submit").click();
  await picker(page).getByRole("button", { name: walletName, exact: true }).click();
  await expect(headerWallet(page)).toHaveAttribute("aria-label",new RegExp(walletName));
  const first = walletName === "Phantom" ? "Long" : "Short";
  const second = first === "Long" ? "Short" : "Long";
  const marginInput = page.getByLabel("Margin in SOL", { exact: true });
  const positionRent = local.minimumBalanceForRentExemption(137n);
  const marginRent = local.minimumBalanceForRentExemption(96n);
  const fresh = await fixture.state();
  expect(fresh.margin).toBeNull();
  await expect(page.locator(".ticket .trade-amount")).toContainText(sol(fresh.walletSol - marginRent - positionRent - 23000n));
  await expect(page.locator(".ticket details.account-tools")).not.toHaveAttribute("open", "");
  await expect(page.getByRole("button", { name: "Initialize margin", exact: true })).toBeHidden();
  await expect(page.locator("#max")).toBeEnabled();
  const peak = [];

  async function reviewOpen(side, margin, shortfall, newMargin = false) {
    await page.getByRole("button", { name: side, exact: true }).click();
    await marginInput.fill(String(margin));
    const leverage = page.getByRole("slider", { name: "Leverage" });
    await leverage.press("Home");
    if (newMargin) await leverage.press("ArrowRight");
    await expect(leverage).toHaveValue(newMargin ? "2" : "1");
    const approval = await review(page, `Open ${side}`);
    const rent = positionRent + (newMargin ? marginRent : 0n);
    await expect(approval.getByText("Auto funding from wallet")).toHaveCount(shortfall > 0n ? 1 : 0);
    if (shortfall > 0n) await expect(approval.getByText(sol(shortfall), { exact: true }).first()).toBeVisible();
    if (newMargin) {
      await approval.locator("summary").click();
      await expect(approval.getByText("Margin account rent", { exact: true })).toBeVisible();
      await expect(approval.getByText("Position account rent", { exact: true })).toBeVisible();
    }
    await expect(approval.getByText(sol(shortfall + rent + 23000n), { exact: true })).toBeVisible();
    return approval;
  }

  async function executeOpen(approval, side, names, margin, shortfall, paidFee, nonce) {
    const before = await fixture.state();
    const beforeVaults = fixture.vaultBalances();
    const { signed, sent } = fixture;
    await sign(page, approval);
    expect(fixture.signed - signed).toBe(1);
    expect(fixture.sent - sent).toBe(1);
    expect(fixture.sentWire).toBe(fixture.walletWire);
    const tx = Transaction.from(Buffer.from(fixture.sentWire, "base64"));
    const instructions = tx.instructions.filter(ix => ix.programId.equals(sdk.program.programId))
      .map(ix => sdk.program.coder.instruction.decode(ix.data));
    expect(instructions.map(ix => ix.name)).toEqual(names);
    expect(BigInt(instructions.at(-1).data.intent.nonce.toString())).toBe(nonce);
    const topUp = instructions.find(ix => ix.name === "depositMargin");
    expect(BigInt(topUp?.data.amount.toString() ?? 0)).toBe(shortfall);
    const after = await fixture.state();
    const leverage = before.margin ? 1 : 2;
    const openFee = margin * BigInt(leverage) * 6n / 10_000n;
    expect(after.margin.free).toBe((before.margin?.free ?? 0n) + shortfall - margin - openFee);
    expect(after.margin.locked).toBe(margin);
    expect(after.capital).toBe(before.capital);
    expect(after.reserved).toBe(margin * 4n);
    expect(after.trades).toHaveLength(1);
    expect(after.trades[0].nonce).toBe(nonce);
    expect(after.trades[0].side).toBe(side.toLowerCase());
    expect(after.trades[0].leverage).toBe(leverage);
    expect(before.walletSol - after.walletSol).toBe(shortfall + positionRent + (before.margin ? 0n : marginRent) + paidFee);
    expect(fixture.vaultBalances()).toEqual({ lp: beforeVaults.lp,
      margin: beforeVaults.margin + shortfall - openFee, fees: beforeVaults.fees + openFee });
    const simulation = fixture.simulations.at(-1);
    expect(simulation.signed).toBe(true);
    expect(simulation.units).toBeLessThan(180_000);
    expect(simulation.packetSize).toBeLessThanOrEqual(1232);
    peak.push(`${simulation.units}/${simulation.packetSize}`);
  }

  let approval = await reviewOpen(first, 0.5, 500_600_000n, true);
  await page.evaluate(() => { window.terminalTest.mutate = "funding-amount"; });
  await approval.getByRole("button", { name: /^Sign with / }).click();
  await expect(page.getByRole("status")).toContainText("reviewed instruction program, order, data, or accounts changed");
  expect(fixture.sent).toBe(0);
  expect((await fixture.state()).margin).toBeNull();
  approval = await reviewOpen(first, 0.5, 500_600_000n, true);
  const guard = walletName === "Phantom" && process.env.DARDO_LIGHTHOUSE_ELF;
  await page.evaluate(mutation => { window.terminalTest.mutate = mutation; }, guard ? "physical-guard" : "physical-price");
  await executeOpen(approval, first, ["initializeUserMargin", "depositMargin", "openPosition"], 500_000_000n, 500_600_000n, 23000n, 0n);
  await page.evaluate(() => { window.terminalTest.mutate = false; });
  await sign(page, await review(page, "Review close"));

  approval = await reviewOpen(second, 0.5, 900_000n);
  const sent = fixture.sent;
  fixture.fundOnSign = 100_000n;
  await approval.getByRole("button", { name: /^Sign with / }).click();
  await expect(page.getByRole("status")).toContainText("wallet funding amount changed");
  expect(fixture.sent).toBe(sent);
  approval = await reviewOpen(second, 0.5, 800_000n);
  await executeOpen(approval, second, ["depositMargin", "openPosition"], 500_000_000n, 800_000n, 5000n, 1n);
  await sign(page, await review(page, "Review close"));

  approval = await reviewOpen(first, 0.25, 0n);
  await executeOpen(approval, first, ["openPosition"], 250_000_000n, 0n, 5000n, 2n);
  await sign(page, await review(page, "Review close"));
  const flat = await fixture.state();
  expect(flat.trades).toHaveLength(0);
  expect(flat.reserved).toBe(0n);
  expect(flat.margin.locked).toBe(0n);
  expect(fixture.vaultBalances().margin).toBe(flat.margin.free);
  console.log(`${walletName} one-signature new/partial/funded signed CU and packet bytes: ${peak.join(", ")}`);
});

test(`${walletName} records Compute Budget diagnostics and discards exact and modified signatures`, async ({ page }) => {
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture);
  await page.goto("/?wallet-budget-diagnostic=1#vaults");
  await choose(page, walletName);
  await expect(headerWallet(page)).toHaveAttribute("aria-label",new RegExp(walletName));
  await page.getByLabel("Deposit amount in SOL").fill("0.05");
  const original = await fixture.state();
  for (const [mutate, expected] of [
    [false, /Message passed the verifier.*RPC fee for returned message 5000 lamports/],
    ["physical-price", /Message passed the verifier.*price 100000.*23000 lamports/],
    ["budget-price", /compute budget changed.*price 90000.*18000 lamports.*RPC fee for returned message unavailable/],
    ["budget-with-guard", /compute budget changed.*Lighthouse instructions 1, decoded Lamports assertions 1/],
  ]) {
    await page.evaluate(value => { window.terminalTest.mutate = value; }, mutate);
    const dialog = await review(page, "Deposit liquidity");
    await expect(dialog).toContainText("Compute Budget diagnostic only");
    await dialog.getByRole("button", { name: `Sign with ${walletName}` }).click();
    await expect(page.getByRole("status")).toContainText("Nothing submitted");
    await expect(page.getByRole("status")).toContainText(expected);
    expect(fixture.sent).toBe(0);
    const state = await fixture.state();
    expect(state.lpShares).toBeNull();
    expect(state.walletSol).toBe(original.walletSol);
    expect(state.capital).toBe(original.capital);
  }
  expect(fixture.signed).toBe(4);

  await page.goto("/#vaults");
  await choose(page, walletName);
  await expect(headerWallet(page)).toHaveAttribute("aria-label",new RegExp(walletName));
  await page.getByLabel("Deposit amount in SOL").fill("0.05");
  await page.evaluate(() => { window.terminalTest.mutate = "budget-price"; });
  const normal = await review(page, "Deposit liquidity");
  await expect(normal).not.toContainText("Compute Budget diagnostic only");
  await normal.getByRole("button", { name: `Sign with ${walletName}` }).click();
  await expect(page.getByRole("status")).toContainText("compute budget changed");
  await expect(page.getByRole("status")).not.toContainText("RPC fee for returned message");
  expect(fixture.sent).toBe(0);
  expect(fixture.simulations.some(sample => sample.signed)).toBe(false);
  expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith("dardo:devnet:pending:")))).toBe(false);
});

test(`${walletName} enforces the authorized priority fee and reconciles the amount paid`, async ({ page }) => {
  test.setTimeout(60_000);
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture);
  await page.goto("/#vaults");
  await choose(page, walletName);
  await expect(headerWallet(page)).toHaveAttribute("aria-label",new RegExp(walletName));
  await page.getByLabel("Deposit amount in SOL").fill("0.05");
  const rent = fixture.local.minimumBalanceForRentExemption(80n);
  const original = await fixture.state();
  const maxDebit = 50_000_000n + rent + 23_000n;
  const setMutation = mutate => page.evaluate(value => { window.terminalTest.mutate = value; }, mutate);
  const confirm = dialog => dialog.getByRole("button", { name: `Sign with ${walletName}` }).click();

  const consent = await review(page, "Deposit liquidity");
  await expect(consent.getByText("Estimated network fee", { exact: true })).toBeHidden();
  await consent.locator("summary").click();
  await expect(consent).toContainText("Your wallet may adjust network fees within the stated maximum");
  for (const [label, amount] of [["Estimated network fee", 5_000n], ["Maximum network fee", 23_000n],
    ["Account rent", rent], ["Maximum total debit", maxDebit]]) {
    const sol = (Number(amount) / 1_000_000_000).toFixed(9).replace(/0+$/, "");
    await expect(consent.getByText(label, { exact: true }).locator("..").locator("b")).toContainText(`${sol} SOL`);
  }

  fixture.setWalletLamports(Number(maxDebit - 1n));
  await confirm(consent);
  await expect(page.getByRole("status")).toContainText("Insufficient wallet SOL");
  expect(fixture.signed).toBe(0);
  expect(fixture.sent).toBe(0);
  await page.keyboard.press("Escape");
  fixture.setWalletLamports(Number(original.walletSol));

  await setMutation("over-cap-price");
  await confirm(await review(page, "Deposit liquidity"));
  await expect(page.getByRole("status")).toContainText("compute budget changed");
  expect(fixture.sent).toBe(0);
  expect(fixture.simulations.some(sample => sample.signed)).toBe(false);

  await setMutation("physical-price");
  for (const [set, reset, error] of [
    ["repriceOnSign", "feeChanged", "RPC fee did not match"],
    ["feeUnavailableOnSign", "feeUnavailable", "The network fee could not be verified"],
    ["rentChangedOnSign", "rentChanged", "Account rent changed"],
  ]) {
    fixture[set] = true;
    await confirm(await review(page, "Deposit liquidity"));
    await expect(page.getByRole("status")).toContainText(error);
    expect(fixture.sent).toBe(0);
    fixture[set] = false;
    fixture[reset] = false;
  }

  expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith("dardo:devnet:pending:")))).toBe(false);
  await sign(page, await review(page, "Deposit liquidity"));
  await expect(page.getByRole("status")).toContainText("Network fee paid 0.000023 SOL.");
  const deposited = await fixture.state();
  expect(deposited.lpShares).toBe(50_000_000n);
  expect(original.walletSol - deposited.walletSol).toBe(maxDebit);
  expect(fixture.walletWire).toBe(fixture.sentWire);
  expect(fixture.sent).toBe(1);
  expect(fixture.feeMessages.some(({ units, price, fee }) => units === 180_000 && price === 100_000 && fee === 23_000)).toBe(true);

  await setMutation(false);
  fixture.wrongReceiptFee = true;
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await page.getByLabel("Withdraw amount in SOL").fill("0.05");
  await sign(page, await review(page, "Withdraw liquidity"));
  await expect(page.getByRole("status")).not.toContainText("Network fee paid");
  const withdrawn = await fixture.state();
  expect(withdrawn.lpShares).toBe(0n);
  expect(withdrawn.walletSol - deposited.walletSol).toBe(49_995_000n);
  expect(fixture.sent).toBe(2);
});

test(`${walletName} executes pinned Lighthouse guards and blocks failed assertions and changed deployments`, async ({ page }) => {
  test.skip(!process.env.DARDO_LIGHTHOUSE_ELF, "Requires the pinned Lighthouse ELF");
  test.setTimeout(60_000);
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture);
  await page.goto("/#vaults");
  await choose(page, walletName);
  await expect(headerWallet(page)).toHaveAttribute("aria-label",new RegExp(walletName));
  await page.getByLabel("Deposit amount in SOL").fill("1");
  const setGuard = guard => page.evaluate(value => { window.terminalTest.mutate = value; }, guard);
  await setGuard("guard-fail");
  await (await review(page, "Deposit liquidity")).getByRole("button", { name: `Sign with ${walletName}` }).click();
  await expect(page.getByRole("status")).toContainText("Lighthouse balance assertion failed");
  expect(fixture.sent).toBe(0);
  expect(fixture.guardSimulations[0].failedIndex).toBe(fixture.guardSimulations[0].guardIndex);

  await setGuard("physical-guard");
  fixture.changedLighthouse = true;
  await (await review(page, "Deposit liquidity")).getByRole("button", { name: `Sign with ${walletName}` }).click();
  await expect(page.getByRole("status")).toContainText("Lighthouse deployment changed");
  expect(fixture.sent).toBe(0);

  fixture.changedLighthouse = false;
  await sign(page, await review(page, "Deposit liquidity"));
  await expect(page.getByRole("status")).toContainText("Network fee paid 0.000023 SOL.");
  expect((await fixture.state()).lpShares).toBe(1_000_000_000n);
  await setGuard("guard-multi");
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await page.getByLabel("Withdraw amount in SOL").fill("1");
  await sign(page, await review(page, "Withdraw liquidity"));
  expect((await fixture.state()).lpShares).toBe(0n);
  expect(fixture.guardSends).toEqual(fixture.guardSimulations.slice(-2).map(sample => sample.wire));
  expect(fixture.guardSimulations.every(sample => sample.units < 180_000)).toBe(true);
  console.log(`${walletName} pinned Lighthouse CU: ${fixture.guardSimulations.map(sample => sample.units).join(", ")}`);
});

test(`${walletName} fails closed on wrong cluster, declined signature, account change, stale quote and pending duplicates`, async ({ page }) => {
  test.setTimeout(100_000);
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture);
  await page.goto("/#trade");
  await expect(page.locator("#marketTitle")).toHaveText("TROLL / SOL");
  fixture.wrongGenesis = true;
  await choose(page, walletName);
  await expect(page.getByRole("status")).toContainText(`${walletName} · The RPC is not connected to Solana Devnet`);
  fixture.wrongGenesis = false;
  await connect(page, walletName);
  await page.locator(".ticket").locator(".account-tools > summary").click();

  const initialization = await review(page, "Initialize margin");
  await page.evaluate(() => { window.terminalTest.reject = true; });
  await initialization.getByRole("button", { name: /^Sign with / }).click();
  await expect(page.getByRole("status")).toContainText("declined");
  expect(fixture.sent).toBe(0);
  expect((await fixture.state()).margin).toBeNull();

  await page.evaluate(() => { window.terminalTest.changeOnSign = true; });
  await (await review(page, "Initialize margin")).getByRole("button", { name: /^Sign with / }).click();
  await expect(headerWallet(page)).toHaveAttribute("title", fixture.other.publicKey.toBase58());
  expect(fixture.sent).toBe(0);
  await page.evaluate(name => {
    window.terminalTest.changeOnSign = false;
    window.terminalTest.connected[name].change();
  }, walletName);
  await expect(headerWallet(page)).toHaveAttribute("title", fixture.owner.publicKey.toBase58());
  await page.locator(".ticket").locator(".account-tools > summary").click();

  await page.evaluate(() => { window.terminalTest.mutate = true; });
  await (await review(page, "Initialize margin")).getByRole("button", { name: /^Sign with / }).click();
  await expect(page.getByRole("status")).toContainText("different or invalid transaction");
  expect(fixture.sent).toBe(0);
  await page.evaluate(() => { window.terminalTest.mutate = false; });

  await page.evaluate(() => { window.terminalTest.mutate = "guard-unknown"; });
  await (await review(page, "Initialize margin")).getByRole("button", { name: /^Sign with / }).click();
  await expect(page.getByRole("status")).toContainText("unsupported Lighthouse assertion variant");
  expect(fixture.sent).toBe(0);
  await page.evaluate(() => { window.terminalTest.mutate = false; });

  fixture.repriceOnSign = true;
  await (await review(page, "Initialize margin")).getByRole("button", { name: /^Sign with / }).click();
  await expect(page.getByRole("status")).toContainText("Final network costs changed");
  expect(fixture.sent).toBe(0);
  fixture.repriceOnSign = false;
  fixture.feeChanged = false;

  const late = await review(page, "Initialize margin");
  await page.clock.install();
  await page.evaluate(() => { window.terminalTest.holdSign = true; });
  await late.getByRole("button", { name: /^Sign with / }).click();
  await expect.poll(() => page.evaluate(() => typeof window.terminalTest.release)).toBe("function");
  await page.clock.fastForward(120_100);
  await expect(page.getByRole("status")).toContainText("signing request timed out");
  await page.evaluate(() => {
    window.terminalTest.holdSign = false;
    window.terminalTest.release();
  });
  expect(fixture.sent).toBe(0);

  fixture.maskReceipt = true;
  fixture.ambiguousSend = true;
  const dialog = await review(page, "Initialize margin");
  const signButton = dialog.getByRole("button", { name: /^Sign with / });
  await signButton.evaluate(el => { el.click(); el.click(); });
  await expect(page.getByRole("status")).toContainText("Submission status is uncertain");
  expect(fixture.sent).toBe(1);
  await expect(page.getByRole("button", { name: "Initialize margin" })).toBeDisabled();
  fixture.maskReceipt = false;
  await expect(page.getByRole("status")).toContainText("Confirmed on Devnet.", { timeout: 12_000 });
  await page.getByLabel("Margin amount in SOL").fill("20");
  await sign(page, await review(page, "Deposit margin"));

  await page.getByLabel("Margin in SOL", { exact: true }).fill("9");
  await expect(page.locator("#submit")).toHaveText("Market risk limit");
  await expect(page.locator("#submit")).toBeDisabled();
  await page.getByLabel("Margin in SOL", { exact: true }).fill("0.5");
  fixture.publishOnSign = 4;
  const stale = await review(page, "Open Long");
  await stale.getByRole("button", { name: /^Sign with / }).click();
  await expect(page.getByRole("status")).toContainText("price sequence does not match");
  expect(fixture.sent).toBe(2);
  expect((await fixture.state()).trades).toHaveLength(0);
});

}

test("switching provider during a scoped owner read keeps the old review from reopening", async ({ page }) => {
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture);
  await page.goto("/#vaults");
  await choose(page, "Phantom");
  await expect(headerWallet(page)).toHaveAttribute("aria-label",new RegExp("Phantom"));
  await page.getByLabel("Deposit amount in SOL").fill("0.05");
  await expect(page.getByRole("button", { name: "Deposit liquidity", exact: true })).toBeEnabled();

  let releaseRead;
  fixture.beforeRpc = request => {
    if (request.method !== "getAccountInfo" || releaseRead) return;
    return new Promise(resolve => { releaseRead = resolve; });
  };
  await page.getByRole("button", { name: "Deposit liquidity", exact: true }).click();
  await expect.poll(() => typeof releaseRead).toBe("function");
  await choose(page, "Solflare");
  await expect(headerWallet(page)).toHaveAttribute("aria-label",new RegExp("Solflare"));
  releaseRead();
  await page.getByLabel("Deposit amount in SOL").fill("0.05");
  await expect(page.getByRole("button", { name: "Deposit liquidity", exact: true })).toBeEnabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(fixture.signed).toBe(0);
  expect(fixture.sent).toBe(0);
  const dialog = await review(page, "Deposit liquidity");
  await expect(dialog.getByRole("button", { name: "Sign with Solflare" })).toBeVisible();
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

test("the selector reports missing wallets and ignores an unscoped provider", async ({ page }) => {
  const fixture = await createTerminalFixture();
  await attachTerminal(page, fixture, { names: [] });
  await page.goto("/#trade");
  await headerWallet(page).click();
  await expect(picker(page).getByText("Install Phantom or Solflare to continue.")).toBeVisible();
  for (const name of ["Phantom", "Solflare"]) {
    await expect(picker(page).getByRole("button", { name, exact: true })).toBeDisabled();
  }
  await page.keyboard.press("Escape");
  await expect(headerWallet(page)).toBeFocused();
  expect(fixture.signed).toBe(0);
});

for (const first of ["Phantom", "Solflare"]) {
  const second = first === "Phantom" ? "Solflare" : "Phantom";
  test(`switching ${first} → ${second} invalidates review and signature, and reconciles pending by owner`, async ({ page }) => {
    test.setTimeout(60_000);
    const fixture = await createTerminalFixture();
    await attachTerminal(page, fixture);
    await page.goto("/#trade");

    await page.evaluate(() => { window.terminalTest.rejectConnect = true; });
    await choose(page, first);
    await expect(page.getByRole("status")).toContainText(`${first} signature or connection was declined`);
    await connect(page, first);
    const marginTools = page.locator(".ticket").locator(".account-tools > summary");
    await marginTools.click();

    const initialReview = await review(page, "Initialize margin");
    await expect(initialReview.getByRole("button", { name: `Sign with ${first}` })).toBeVisible();
    await page.evaluate(name => window.terminalTest.connected[name].change(), first);
    await expect(initialReview).toHaveCount(0);
    await expect(headerWallet(page)).toHaveAttribute("title", fixture.other.publicKey.toBase58());
    expect(fixture.signed).toBe(0);
    await page.evaluate(name => window.terminalTest.connected[name].change(), first);
    await expect(headerWallet(page)).toHaveAttribute("title", fixture.owner.publicKey.toBase58());
    await marginTools.click();

    const reviewed = await review(page, "Initialize margin");
    await reviewed.getByRole("button", { name: "Switch wallet" }).click();
    await expect(picker(page).getByRole("button", { name: first, exact: true })).toBeDisabled();
    await picker(page).getByRole("button", { name: second, exact: true }).click();
    await expect(headerWallet(page)).toHaveAttribute("aria-label",new RegExp(second));
    await expect(headerWallet(page)).toHaveAttribute("title", fixture.owner.publicKey.toBase58());
    await expect(reviewed).toHaveCount(0);
    expect(fixture.signed).toBe(0);
    if (!(await marginTools.evaluate(summary => summary.parentElement.open))) await marginTools.click();

    await page.evaluate(() => { window.terminalTest.holdSign = true; });
    const signing = await review(page, "Initialize margin");
    await signing.getByRole("button", { name: `Sign with ${second}` }).click();
    await expect.poll(() => page.evaluate(() => typeof window.terminalTest.release)).toBe("function");
    await choose(page, first);
    await expect(headerWallet(page)).toHaveAttribute("aria-label",new RegExp(first));
    await page.evaluate(() => {
      window.terminalTest.holdSign = false;
      window.terminalTest.release();
    });
    if (!(await marginTools.evaluate(summary => summary.parentElement.open))) await marginTools.click();
    await expect(page.getByRole("button", { name: "Initialize margin", exact: true })).toBeEnabled();
    expect(fixture.sent).toBe(0);

    fixture.maskReceipt = true;
    fixture.ambiguousSend = true;
    await (await review(page, "Initialize margin")).getByRole("button", { name: `Sign with ${first}` }).click();
    await expect(page.getByRole("status")).toContainText("Submission status is uncertain");
    expect(fixture.sent).toBe(1);
    await choose(page, second);
    await expect(headerWallet(page)).toHaveAttribute("aria-label",new RegExp(second));
    await expect(page.getByRole("status")).toContainText("Checking the previous transaction");
    await page.evaluate(name => window.terminalTest.connected[name].change(), second);
    await expect(headerWallet(page)).toHaveAttribute("title", fixture.other.publicKey.toBase58());
    await expect(page.getByRole("status")).toHaveCount(0);
    expect((await fixture.state(fixture.other.publicKey)).margin).toBeNull();
    await page.evaluate(name => window.terminalTest.connected[name].change(), second);
    await expect(page.getByRole("status")).toContainText("Checking the previous transaction");
    fixture.maskReceipt = false;
    await expect(page.getByRole("status")).toContainText(`Confirmed on Devnet. Signed with ${first}.`);
    expect(fixture.sent).toBe(1);
    expect((await fixture.state()).margin.free).toBe(0n);
  });
}
