const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Keypair, Transaction } = require("@solana/web3.js");
const { FailedTransactionMetadata } = require("litesvm");
const { createTerminalFixture } = require("../support/terminal.cjs");

test("deployed V1 executes two isolated markets through reviewed market-scoped packets", async () => {
  const { MINT } = await import("../../apps/web/app/r07/live/devnet.ts");
  const { planAction, refreshTradePlan } = await import("../../apps/web/app/r07/live/transaction.ts");
  const { withReviewedBudget } = await import("../../apps/web/app/r07/live/reviewed-wire.ts");
  const { validatePacket } = await import("../../apps/web/app/api/terminal/packet.ts");
  const { createGateway } = await import("../../apps/web/app/api/terminal/gateway.ts");
  const { tradeFact } = await import("../../apps/web/app/r07/live/history-receipt.ts");
  const { availableLeverage } = await import("../../apps/web/app/r07/live/admission.ts");
  const { dardoInstructions, marketAccounts, traderAccounts, sessionAddress } = await import("../../packages/sdk/instructions.ts");
  const { runKeeper } = await import("../../packages/sdk/keeper.ts");
  const fixture = await createTerminalFixture();
  const { local, connection, owner, other, market: primary, signAndSend } = fixture;
  const sdk = dardoInstructions({ connection });
  const mint = Keypair.generate().publicKey;
  await assert.rejects(fixture.state(owner.publicKey, undefined, mint), /registration/);
  const second = await fixture.addMarket(mint);
  assert.equal((await fixture.state(owner.publicKey, undefined, mint)).oracle.status, "Warmup");
  const primaryAccounts = marketAccounts(primary, "live");
  const firstTrader = traderAccounts(primary, owner.publicKey, 0n);
  const secondTrader = traderAccounts(second.market, owner.publicKey, 0n);
  const secondKeys = [...Object.values(second.accounts), second.source, secondTrader.userMargin, secondTrader.position,
    sessionAddress(secondTrader.userMargin)];
  const primaryKeys = [...Object.values(primaryAccounts), firstTrader.userMargin, firstTrader.position, sessionAddress(firstTrader.userMargin)];
  const snapshot = keys => keys.map(key => local.getAccount(key));
  assert.ok(primaryKeys.every(key => secondKeys.every(otherKey => !key.equals(otherKey))));
  assert.notEqual(String(fixture.publisher.publicKey), String(second.oracle.publicKey));

  for (let i = 0; i < 63; i++) {
    await fixture.publish();
    await second.publish();
  }
  await second.activate();
  await fixture.initializeMargin(2_000_000_000n);
  signAndSend(owner, [await sdk.initializeMargin(second.market, owner.publicKey),
    await sdk.changeMargin(second.market, owner.publicKey, "deposit", 3_000_000_000n)]);
  const delegate = Keypair.generate();
  await fixture.authorizeSession(delegate.publicKey);
  signAndSend(owner, [await sdk.initializeSession(second.market, owner.publicKey),
    await sdk.authorizeSession(second.market, owner.publicKey, 0n, other.publicKey, {
      expiresAtSlot: 1000n, maxMargin: 500_000_000n, maxNotional: 5_000_000_000n, budget: 1_000_000_000n,
      maxLeverage: 10, maxOrders: 2, allowOpen: true, allowClose: true,
    })]);

  const state = base => fixture.state(owner.publicKey, undefined, base);
  async function packet(base, action) {
    const plan = await planAction(connection, await state(base), action);
    local.expireBlockhash();
    const tx = withReviewedBudget(new Transaction({ feePayer: owner.publicKey, recentBlockhash: local.latestBlockhash() }).add(...plan.instructions));
    tx.sign(owner);
    return { tx, plan, wire: tx.serialize().toString("base64") };
  }
  function rejected(actor, ix, expected) {
    local.expireBlockhash();
    const tx = new Transaction({ feePayer: actor.publicKey, recentBlockhash: local.latestBlockhash() }).add(ix);
    tx.sign(actor);
    const result = local.sendTransaction(tx);
    assert.ok(result instanceof FailedTransactionMetadata);
    assert.match(result.meta().logs().join("\n"), expected);
  }

  const open = side => ({ kind: "open", side, margin: 100_000_000n, leverage: side === "long" ? 5 : 10 });
  const a = await packet(MINT, open("long"));
  const b = await packet(mint, open("short"));
  await assert.rejects(validatePacket(connection, b.wire, true, undefined, MINT), /account keys|instruction/);
  await assert.rejects(validatePacket(connection, a.wire, true, undefined, mint), /account keys|instruction/);
  await assert.rejects(refreshTradePlan(connection, a.plan, await state(mint)), /selected market changed/);
  const bBefore = snapshot(secondKeys);
  const primaryOpen = await packet(MINT, open("long"));
  await validatePacket(connection, primaryOpen.wire, true, undefined, MINT);
  fixture.submit(primaryOpen.tx);
  assert.deepEqual(snapshot(secondKeys), bBefore);

  // Direct gateway route with real account reads and LiteSVM forwarding.
  const permissions = new Map([[String(MINT), true], [String(mint), false]]);
  const gateway = createGateway({ connection: () => connection, call: async body => ({
    result: fixture.handle({ id: "test", ...body }).result,
  }) }, async scope => permissions.get(scope) === true);
  const simulate = (wire, sigVerify) => ({ jsonrpc: "2.0", id: "sim", method: "simulateTransaction",
    params: [wire, { encoding: "base64", commitment: "confirmed", sigVerify, replaceRecentBlockhash: false }] });
  const send = wire => ({ jsonrpc: "2.0", id: "send", method: "sendTransaction", params: [wire, {
    encoding: "base64", maxRetries: 2, preflightCommitment: "confirmed", minContextSlot: 1,
  }] });
  await assert.rejects(gateway(simulate(b.wire, true), undefined, mint), /opening_suspended/);
  permissions.set(String(mint), true);

  const intent = { nonce: 0n, sequence: (await state(mint)).oracle.sequence, expiresAtSlot: 100n,
    limitPrice: (await state(mint)).oracle.mark, maxOpenFee: 1_000_000n };
  rejected(other, await sdk.openDelegated(primary, owner.publicKey, other.publicKey, other.publicKey, 1n,
    "short", 100_000_000n, 1, { ...intent, sequence: (await state(MINT)).oracle.sequence, nonce: 1n,
      limitPrice: (await state(MINT)).oracle.mark }, "live"), /WrongDelegate/);

  const aBeforeB = snapshot(primaryKeys);
  const current = await packet(mint, open("short"));
  const unsigned = Buffer.from(Transaction.populate(current.tx.compileMessage()).serialize({ requireAllSignatures: false })).toString("base64");
  assert.equal((await gateway(simulate(unsigned, false), undefined, mint)).result.value.err, null);
  assert.equal((await gateway(simulate(current.wire, true), undefined, mint)).result.value.err, null);
  const { result: signature } = await gateway(send(current.wire), undefined, mint);
  const lookup = { jsonrpc: "2.0", id: "tx", method: "getTransaction",
    params: [signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }] };
  assert.equal((await gateway(lookup, undefined, MINT)).result, null);
  assert.ok((await gateway(lookup, undefined, mint)).result);
  const receipt = await connection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  assert.equal((await tradeFact(connection, receipt, String(owner.publicKey), mint)).side, "short");
  assert.equal(await tradeFact(connection, receipt, String(owner.publicKey), MINT), undefined);
  assert.deepEqual(snapshot(primaryKeys), aBeforeB);
  assert.equal((await state(MINT)).trades[0].side, "long");
  assert.equal((await state(mint)).trades[0].side, "short");

  const secondBeforeRevoke = snapshot(secondKeys);
  signAndSend(owner, [await sdk.revokeSession(primary, owner.publicKey, 1n)]);
  assert.deepEqual(snapshot(secondKeys), secondBeforeRevoke);
  assert.equal((await state(MINT)).session.active, false);
  assert.equal((await state(mint)).session.active, true);

  await fixture.publish();
  await second.publish(2_000_000_000_000n, 9_000_000_000n);
  assert.equal(availableLeverage(await state(mint), "short", 100_000_000n), 0);
  assert.equal(availableLeverage(await state(MINT), "long", 100_000_000n), 10);
  await assert.rejects(packet(mint, open("short")), /risk limit|Reduce only/);
  const beforeClose = snapshot(secondKeys);
  const close = await packet(MINT, { kind: "close", nonce: 0n });
  fixture.submit(close.tx);
  assert.equal((await state(MINT)).trades.length, 0);
  assert.deepEqual(snapshot(secondKeys), beforeClose);

  // A 10× SHORT reaches KO once the market reprices. Step the mark gradually
  // so TWAP stays coherent while the depth floor keeps new exposure disabled.
  const secondMark = 2_000_000_000_000n;
  for (let i = 0; i < 18; i++) {
    await fixture.publish();
    await second.publish(secondMark + BigInt(i + 1) * (secondMark / 200n), 9_000_000_000n);
  }
  const simulateIx = ix => {
    const tx = new Transaction({ feePayer: other.publicKey, recentBlockhash: local.latestBlockhash() }).add(ix);
    tx.sign(other);
    return local.simulateTransaction(tx);
  };
  const keys = await sdk.settle(second.market, owner.publicKey, 0n, other.publicKey, "live");
  keys.keys.find(key => key.pubkey.equals(second.accounts.feed)).pubkey = primaryAccounts.feed;
  rejected(other, keys, /InvalidFeed|Constraint/);
  const settle = () => runKeeper({
    client: sdk, actor: other.publicKey, candidates: [{ market: second.market, owner: owner.publicKey, nonce: 0n }],
    mode: "live", snapshot: addresses => addresses.map(key => local.getAccount(key)),
    preflight: async ix => !(simulateIx(ix) instanceof FailedTransactionMetadata),
    submit: async ix => signAndSend(other, [ix]),
  });
  assert.deepEqual(await settle(), ["stale"]);
  assert.equal((await state(mint)).trades.length, 1);

  for (let i = 0; i < 63; i++) {
    await fixture.publish();
    await second.publish(secondMark * 109n / 100n);
  }
  assert.equal(availableLeverage(await state(mint), "short", 100_000_000n), 10);
  const beforeKeeper = snapshot(primaryKeys);
  assert.deepEqual(await settle(), ["submitted"]);
  assert.equal((await state(mint)).trades.length, 0);
  assert.deepEqual(snapshot(primaryKeys), beforeKeeper);
  assert.equal((await state(mint)).reserved, 0n);
  assert.equal((await state(mint)).margin.locked, 0n);
  const recovered = await state(mint);
  const primaryAfterRecovery = snapshot(primaryKeys);
  signAndSend(other, [await sdk.openDelegated(second.market, owner.publicKey, other.publicKey, other.publicKey,
    recovered.session.generation, "long", 100_000_000n, 5, { ...intent, nonce: 1n,
      sequence: recovered.oracle.sequence, limitPrice: recovered.oracle.mark }, "live")]);
  assert.equal((await state(mint)).trades[0].nonce, 1n);
  assert.deepEqual(snapshot(primaryKeys), primaryAfterRecovery);
});
