const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Keypair, Transaction } = require("@solana/web3.js");
const { FailedTransactionMetadata, TransactionMetadata } = require("litesvm");
const { createTerminalFixture } = require("../support/terminal.cjs");

const collateral = 500_000_000n;
const fee = 300_000n;
const mark = 1_000_000_000_000n;
const step = 100_000_000n;

for (const [route, side] of [["owner", "long"], ["owner", "short"], ["delegate", "long"], ["delegate", "short"]]) {
  test(`${route} ${side} opens and closes only within the reviewed sequence, slot and financial limits`, async () => {
    const { dardoInstructions, traderAccounts } = await import("../../packages/sdk/instructions.ts");
    const fixture = await createTerminalFixture();
    const { owner, local, market } = fixture;
    const sdk = dardoInstructions({ connection: fixture.connection });
    await fixture.initializeMargin(2_000_000_000n);
    const actor = route === "owner" ? owner : Keypair.generate();
    if (route === "delegate") {
      assert.ok(local.airdrop(actor.publicKey, 1_000_000_000n) instanceof TransactionMetadata);
      await fixture.authorizeSession(actor.publicKey);
    }
    const state = await fixture.state();
    const { nonce } = state.margin;
    const { position: positionAddress } = traderAccounts(market, owner.publicKey, nonce);
    const generation = state.session?.generation;
    const snapshot = async () => {
      const current = await fixture.state();
      return { margin: current.margin, session: current.session, capital: current.capital, reserved: current.reserved,
        longOi: current.longOi, shortOi: current.shortOi, vaults: fixture.vaultBalances(), position: local.getAccount(positionAddress) };
    };
    const open = intent => route === "owner" ?
      sdk.open(market, owner.publicKey, side, collateral, 1, { nonce, ...intent }, "live") :
      sdk.openDelegated(market, owner.publicKey, actor.publicKey, actor.publicKey, generation,
        side, collateral, 1, { nonce, ...intent }, "live");
    const close = intent => route === "owner" ? sdk.close(market, owner.publicKey, nonce, intent, "live") :
      sdk.closeDelegated(market, owner.publicKey, actor.publicKey, generation, nonce, intent, "live");
    async function submit(build, intent, failure) {
      const before = failure && await snapshot();
      local.expireBlockhash();
      const tx = new Transaction({ feePayer: actor.publicKey, recentBlockhash: local.latestBlockhash() })
        .add(await build(intent));
      tx.sign(actor);
      if (failure) {
        const result = local.sendTransaction(tx);
        assert.ok(result instanceof FailedTransactionMetadata);
        assert.match(result.meta().logs().join("\n"), new RegExp(`Error Code: ${failure}\\.`));
        assert.deepEqual(await snapshot(), before);
      } else {
        fixture.submit(tx);
      }
    }
    const direction = side === "long" ? 1n : -1n;
    const openIntent = { sequence: state.oracle.sequence, expiresAtSlot: state.slot + 32n, limitPrice: mark, maxOpenFee: fee };
    await submit(open, { ...openIntent, sequence: openIntent.sequence + 1n }, "WrongSequence");
    await submit(open, { ...openIntent, sequence: openIntent.sequence - 4n }, "WrongSequence");
    await submit(open, { ...openIntent, expiresAtSlot: state.slot - 1n }, "QuoteExpired");
    await submit(open, { ...openIntent, maxOpenFee: fee - 1n }, "QuoteLimit");
    await fixture.publish(mark + direction * step);
    await submit(open, openIntent, "QuoteLimit");
    await fixture.publish(mark);
    const entry = mark - direction * step;
    await fixture.publish(entry);
    fixture.advanceSlots(32);
    await submit(open, openIntent);
    const account = local.getAccount(positionAddress);
    const position = sdk.program.coder.accounts.decode("tradePosition", account.data);
    assert.equal(BigInt(position.entry.toString()), entry);
    assert.equal((await fixture.state()).margin.locked, collateral);
    assert.equal(fixture.vaultBalances().fees, fee);

    const opened = await fixture.state();
    const closeIntent = { sequence: opened.oracle.sequence, expiresAtSlot: opened.slot + 32n, minPayout: collateral - fee };
    await submit(close, { ...closeIntent, sequence: closeIntent.sequence + 1n }, "WrongSequence");
    await submit(close, { ...closeIntent, sequence: closeIntent.sequence - 4n }, "WrongSequence");
    await submit(close, { ...closeIntent, expiresAtSlot: opened.slot - 1n }, "QuoteExpired");
    await submit(close, { ...closeIntent, minPayout: closeIntent.minPayout + 1n }, "QuoteLimit");
    await fixture.publish(entry - direction * step);
    await submit(close, closeIntent, "QuoteLimit");
    const clock = local.getClock();
    clock.unixTimestamp += 31n;
    local.setClock(clock);
    await submit(close, closeIntent, "Halted");
    clock.unixTimestamp -= 31n;
    local.setClock(clock);
    await fixture.publish(entry + direction * step);
    await submit(close, closeIntent);
    assert.equal((await fixture.state()).margin.locked, 0n);
    assert.equal((await fixture.state()).reserved, 0n);
    assert.equal(fixture.vaultBalances().fees, 2n * fee);
    assert.equal(local.getAccount(positionAddress), null);
  });
}

test("a recent slot and nearby sequence cannot override an invalid live source", async () => {
  const { dardoInstructions } = await import("../../packages/sdk/instructions.ts");
  const fixture = await createTerminalFixture();
  const { owner, local, market } = fixture;
  const sdk = dardoInstructions({ connection: fixture.connection });
  await fixture.initializeMargin(2_000_000_000n);
  const state = await fixture.state();
  const ix = await sdk.open(market, owner.publicKey, "long", collateral, 1, {
    nonce: state.margin.nonce, sequence: state.oracle.sequence, expiresAtSlot: state.slot + 32n,
    limitPrice: mark, maxOpenFee: fee,
  }, "live");
  await fixture.publish(mark, false);
  const tx = new Transaction({ feePayer: owner.publicKey, recentBlockhash: local.latestBlockhash() }).add(ix);
  tx.sign(owner);
  const rejected = local.sendTransaction(tx);
  assert.ok(rejected instanceof FailedTransactionMetadata);
  assert.match(rejected.meta().logs().join("\n"), /Error Code: Halted\./);
  assert.deepEqual((await fixture.state()).margin, state.margin);
});

for (const initialized of [false, true]) {
  test(`a failed open rolls back ${initialized ? "partial funding" : "new margin creation and funding"} in the same transaction`, async () => {
    const { dardoInstructions, traderAccounts } = await import("../../packages/sdk/instructions.ts");
    const { withReviewedBudget } = await import("../../apps/web/app/r07/live/reviewed-wire.ts");
    const fixture = await createTerminalFixture();
    const { owner, local, market } = fixture;
    const sdk = dardoInstructions({ connection: fixture.connection });
    if (initialized) await fixture.initializeMargin(100_000_000n);
    const before = await fixture.state();
    const vaults = fixture.vaultBalances();
    const { userMargin, position } = traderAccounts(market, owner.publicKey, 0n);
    const marginAccount = local.getAccount(userMargin);
    const instructions = initialized ? [] : [await sdk.initializeMargin(market, owner.publicKey)];
    instructions.push(await sdk.changeMargin(market, owner.publicKey, "deposit", collateral + fee - (before.margin?.free ?? 0n)));
    instructions.push(await sdk.open(market, owner.publicKey, "long", collateral, 1, {
      nonce: 0n, sequence: before.oracle.sequence, expiresAtSlot: before.slot + 32n, limitPrice: mark - step, maxOpenFee: fee,
    }, "live"));
    const tx = withReviewedBudget(new Transaction({ feePayer: owner.publicKey, recentBlockhash: local.latestBlockhash() })
      .add(...instructions));
    tx.sign(owner);
    const failure = local.sendTransaction(tx);
    assert.ok(failure instanceof FailedTransactionMetadata);
    const logs = failure.meta().logs().join("\n");
    assert.match(logs, /Instruction: DepositMargin/);
    if (!initialized) assert.match(logs, /Instruction: InitializeUserMargin/);
    assert.match(logs, /Instruction: OpenPosition/);
    assert.match(logs, /Error Code: QuoteLimit\./);
    const after = await fixture.state();
    assert.deepEqual(local.getAccount(userMargin), marginAccount);
    assert.equal(local.getAccount(position), null);
    assert.deepEqual(after.margin, before.margin);
    assert.equal(after.reserved, before.reserved);
    assert.equal(after.capital, before.capital);
    assert.equal(after.longOi, before.longOi);
    assert.equal(after.shortOi, before.shortOi);
    assert.equal(before.walletSol - after.walletSol, 5_000n);
    assert.deepEqual(fixture.vaultBalances(), vaults);
  });
}
