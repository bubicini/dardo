const assert = require("node:assert/strict");
const { BN, EventParser } = require("@coral-xyz/anchor");
const { Keypair, PublicKey, SystemProgram } = require("@solana/web3.js");
const bn = x => new BN(String(x));
const SOL = 1_000_000_000n;
const MARK = 1_000_000_000_000_000_000n;

async function checkLiveOracle({ program, send, reject, read, fund, config, admin, risk, setClock, time, readMany, preflight }) {
  const publisher = Keypair.generate();
  const trader = Keypair.generate();
  const liquidator = Keypair.generate();
  await fund(liquidator, 2n * SOL);
  await fund(publisher, 2n * SOL);
  await fund(trader, 120n * SOL);
  if (setClock) await setClock(2_000_000_000n);
  const now = await time();
  const systemProgram = SystemProgram.programId;
  const id = program.programId;
  const derive = (seed, ...keys) => PublicKey.findProgramAddressSync(
    [Buffer.from(seed), ...keys.map(x => x instanceof PublicKey ? x.toBuffer() : x)], id,
  )[0];
  const ix = (name, args, accounts) => program.methods[name](...args).accountsStrict(accounts).instruction();
  const call = async (actor, name, args, accounts) => send(actor, await ix(name, args, accounts));
  const fail = async (actor, name, args, accounts, pattern) =>
    reject(actor, await ix(name, args, accounts), pattern);

  const base = Keypair.generate().publicKey;
  const { AMM, canonicalPool } = await import("../../services/live/pumpswap.mjs");
  const { relayStep } = await import("../../services/live/relay.mjs");
  const { syntheticAccounts } = await import("../live/snapshot.mjs");
  const { dardoInstructions } = await import("../../packages/sdk/instructions.ts");
  const expected = canonicalPool(base);
  const pool = expected.pool;
  const sourceProgram = AMM;
  const network = { mainnet: {} };
  const market = derive("market", base, new PublicKey("So11111111111111111111111111111111111111112"), Buffer.from([1, 0]));
  await call(trader, "proposeMarket", [base, 1], { config, market, proposer: trader.publicKey, systemProgram });
  const book = derive("market-book", market);
  const lpVault = derive("lp-vault", market);
  const marginVault = derive("margin-vault", market);
  const feeVault = derive("fee-vault", market);
  const feed = derive("price-feed", market);
  const source = derive("source-config", market);
  const init = { config, market, book, lpVault, marginVault, feeVault, feed, source,
    admin: admin.publicKey, riskAuthority: risk.publicKey, systemProgram };
  const newMarket = (cap, oracle = publisher.publicKey) =>
    ix("initializeLiveMarket", [cap, pool, sourceProgram, oracle, bn(now - 2_592_000n), network], init);
  await reject(admin, await ix("initializeLiveMarket",
    [10, pool, sourceProgram, publisher.publicKey, bn(now - 2_592_000n), network],
    { ...init, riskAuthority: trader.publicKey }), /ConstraintHasOne/, [trader]);
  await reject(admin, await newMarket(11), /RiskLimit/, [risk]);
  assert.equal(await read(book), null);
  await reject(admin, await newMarket(10, risk.publicKey), /WrongSource/, [risk]);
  await send(admin, await newMarket(10), [risk]);

  const lpPosition = derive("lp-position", market, trader.publicKey);
  const userMargin = derive("user-margin", market, trader.publicKey);
  const owner = trader.publicKey;
  await call(trader, "initializeLpPosition", [], { book, lpPosition, owner, systemProgram });
  await call(trader, "depositLp", [bn(80n * SOL), bn(80n * SOL)], { book, lpVault, lpPosition, owner, systemProgram });
  await call(trader, "initializeUserMargin", [], { book, userMargin, owner, systemProgram });
  await call(trader, "depositMargin", [bn(10n * SOL)], { book, marginVault, userMargin, owner, systemProgram });
  await fail(publisher, "withdrawMargin", [bn(1)], {
    book, marginVault, userMargin, owner: publisher.publicKey, systemProgram,
  }, /ConstraintSeeds|ConstraintHasOne/);
  const activation = { config, book, lpVault, feed, admin: admin.publicKey };
  await fail(admin, "activateMarket", [], activation, /Warmup/);

  let seq = 0;
  const accounts = { feed, source, publisher: publisher.publicKey };
  const payload = (timestamp, mark, changes = {}) => ({
    pool, sourceProgram, version: 1, network, sequence: bn(seq + 1),
    sourceSlot: bn(seq + 1001), timestamp: bn(timestamp),
    mark: bn(mark), depth: bn(50n * SOL), volatilityBps: 0, sourceValid: true, ...changes,
  });
  if (setClock) await setClock(now + 5n);
  let stamp = await time();
  const before = await read(feed);
  await fail(trader, "updatePrice", [payload(stamp, MARK)], { ...accounts, publisher: trader.publicKey }, /ConstraintHasOne/);
  await fail(publisher, "updatePrice", [payload(stamp, MARK, { pool: trader.publicKey })], accounts, /WrongSource/);
  await fail(publisher, "updatePrice", [payload(stamp, MARK, { version: 2 })], accounts, /WrongSource/);
  await fail(publisher, "updatePrice", [payload(stamp + 60n, MARK)], accounts, /InvalidTimestamp/);
  assert.deepEqual(await read(feed), before);
  const parser = new EventParser(id, program.coder);
  async function publish(timestamp, mark = MARK, changes = {}) {
    if (setClock) await setClock(timestamp);
    const result = await call(publisher, "updatePrice", [payload(timestamp, mark, changes)], accounts);
    seq++;
    return [...parser.parseLogs(result.logs)].find(event => event.name === "priceObserved").data;
  }
  let relayed;
  const client = dardoInstructions(program.provider);
  assert.equal(await relayStep({
    expected, createdAt: now - 2_592_000n, readClock: time,
    reader: {
      snapshot: async () => ({ context: { slot: 1001 }, value: syntheticAccounts(expected) }),
      blockTime: async () => Number(stamp),
    },
    readFeed: async () => program.coder.accounts.decode("priceFeed", Buffer.from((await read(feed)).data)),
    publish: async observation => {
      const ix = await client.updatePrice(market, publisher.publicKey, observation);
      const result = await send(publisher, ix);
      relayed = [...parser.parseLogs(result.logs)].find(event => event.name === "priceObserved").data;
    },
  }), true);
  seq++;
  assert.deepEqual(relayed.status, { warmup: {} });
  await fail(publisher, "updatePrice", [payload(stamp, MARK, { sequence: bn(1) })], accounts, /InvalidSequence/);
  await fail(publisher, "updatePrice", [payload(stamp, MARK)], accounts, /InvalidTimestamp/);
  await fail(publisher, "updatePrice", [payload(stamp + 5n, MARK, { sourceSlot: bn(1001) })], accounts, /InvalidSequence/);
  await fail(admin, "activateMarket", [], activation, /Warmup/);
  assert.equal((await read(feed)).data.length, 2256);
  if (!setClock) return;

  // The second observation lasts ten seconds instead of five. The clipped
  // windows still reach full coverage, with time-weighted sample contributions.
  const start = stamp;
  stamp += 5n;
  await publish(stamp, MARK * 101n / 100n);
  stamp += 10n;
  await publish(stamp);
  while (stamp < start + 300n) {
    stamp += 5n;
    await publish(stamp);
  }
  let event = await publish(stamp += 5n);
  assert.equal(event.fast.toString(16), MARK.toString(16));
  const slow = (MARK * 295n + MARK * 101n / 100n * 10n - MARK * 5n) / 300n;
  assert.equal(event.slow.toString(16), slow.toString(16));
  assert.deepEqual(event.status, { warmup: {} });
  event = await publish(stamp += 5n);
  assert.deepEqual(event.status, { active: {} });
  await call(admin, "activateMarket", [], activation);

  const position = nonce => derive("position", userMargin, bn(nonce).toArrayLike(Buffer, "le", 8));
  const order = (nonce, leverage) => [ { long: {} }, bn(SOL), leverage, {
    nonce: bn(nonce), sequence: bn(seq), limitPrice: bn(MARK * 2n), maxOpenFee: bn(SOL), expiresAtSlot: bn("18446744073709551615"),
  }];
  const open = nonce => ({ config, book, feed, userMargin, position: position(nonce), lpVault, marginVault,
    feeVault, owner, rentPayer: owner, systemProgram });
  const finish = nonce => ({ book, feed, userMargin, position: position(nonce), lpVault, marginVault,
    feeVault, owner, actor: owner });
  const close = nonce => [bn(nonce), { sequence: bn(seq), expiresAtSlot: bn("18446744073709551615"), minPayout: bn(0) }];
  await fail(trader, "openPosition", order(0, 11), open(0), /RiskLimit/);
  await publish(stamp += 5n, MARK, { depth: bn(50n * SOL - 1n) });
  await fail(trader, "openPosition", order(0, 10), open(0), /RiskLimit/);
  await publish(stamp += 5n);
  const capital = await Promise.all([lpVault, marginVault, feeVault].map(key => Promise.resolve(read(key)).then(a => BigInt(a.lamports))));
  await call(trader, "openPosition", order(0, 10), open(0));
  await call(trader, "openPosition", order(1, 10), open(1));
  const { runKeeper } = await import("../../packages/sdk/keeper.ts");
  const keeper = () => runKeeper({
    client: dardoInstructions(program.provider), actor: liquidator.publicKey, mode: "live",
    candidates: [{ market, owner, nonce: 1n }], snapshot: readMany,
    preflight: async () => assert.fail("Keeper should skip this mark"),
    submit: async () => assert.fail("Unexpected keeper transaction"),
  });
  assert.deepEqual(await keeper(), ["no-knockout"]);
  assert.deepEqual((await publish(stamp += 5n, MARK * 102n / 100n)).status, { reduceOnly: {} });
  await fail(trader, "openPosition", order(2, 10), open(2), /ReduceOnly/);
  await call(trader, "closePosition", close(0), finish(0));
  const cash = await Promise.all([lpVault, marginVault, feeVault].map(key => Promise.resolve(read(key)).then(a => BigInt(a.lamports))));
  assert.equal(cash.reduce((a, b) => a + b), capital.reduce((a, b) => a + b));

  assert.deepEqual((await publish(stamp += 5n, MARK * 110n / 100n)).status, { halted: {} });
  await fail(trader, "openPosition", order(2, 5), open(2), /Halted/);
  await fail(trader, "closePosition", close(1), finish(1), /Halted/);
  await fail(publisher, "settlePosition", [bn(1)], { ...finish(1), actor: publisher.publicKey }, /Halted/);
  assert.deepEqual(await keeper(), ["stale"]);

  let recovered = false;
  const state = async () => program.coder.accounts.decode("priceFeed", Buffer.from((await read(feed)).data));
  for (let i = 0; i < 12; i++) {
    const prior = (await state()).coherent;
    const next = await publish(stamp += 5n);
    if ("active" in next.status) {
      assert.equal(prior, 2);
      recovered = true;
      break;
    }
    assert.deepEqual(next.status, { halted: {} });
    await fail(trader, "closePosition", close(1), finish(1), /Halted/);
  }
  assert.ok(recovered);
  await call(trader, "closePosition", close(1), finish(1));

  // A broken source persists HALTED and invalidates its history.
  assert.deepEqual((await publish(stamp += 5n, MARK, { sourceValid: false })).status, { halted: {} });
  assert.deepEqual((await publish(stamp += 5n)).status, { warmup: {} });
  await setClock(stamp + 16n);
  await fail(trader, "openPosition", order(2, 5), open(2), /Halted/);
  await call(trader, "withdrawMargin", [bn(1)], { book, marginVault, userMargin, owner, systemProgram });

  // Use the LiteSVM clock to rebuild complete coverage and move gradually.
  // The latest mark can reach the short KO without a disallowed jump.
  assert.deepEqual((await publish(stamp += 20n)).status, { warmup: {} });
  for (let i = 0; i < 62; i++) event = await publish(stamp += 5n);
  assert.deepEqual(event.status, { active: {} });
  const shortArgs = order(2, 10);
  shortArgs[0] = { short: {} };
  shortArgs[3].limitPrice = bn(MARK);
  const ledgerSum = async () => (await Promise.all([lpVault, marginVault, feeVault]
    .map(async key => BigInt((await read(key)).lamports)))).reduce((a, b) => a + b);
  const beforeShort = await ledgerSum();
  const opened = await call(trader, "openPosition", shortArgs, open(2));
  const { keeperIndex } = await import("../../packages/sdk/keeper-index.ts");
  const index = keeperIndex(dardoInstructions(program.provider), []);
  index.ingest(1, "confirmed-short-fixture", opened.logs);
  index.ingest(1, "confirmed-short-fixture", opened.logs);
  assert.equal(index.status().pending, 1);
  for (let i = 1; i <= 85; i++) event = await publish(stamp += 5n, MARK * BigInt(1000 + i) / 1000n);
  assert.deepEqual(event.status, { reduceOnly: {} });
  const beforeConflict = await read(position(2));
  await fail(publisher, "settlePosition", [bn(2)], { ...finish(2), actor: publisher.publicKey }, /PublisherConflict/);
  assert.deepEqual(await read(position(2)), beforeConflict);
  let settled;
  await index.reconcile(100_000, (candidates) => runKeeper({
    client: dardoInstructions(program.provider), actor: liquidator.publicKey, mode: "live",
    candidates, snapshot: readMany,
    preflight: async instruction => preflight(liquidator, instruction),
    submit: async instruction => {
      const result = await send(liquidator, instruction);
      settled = [...parser.parseLogs(result.logs)].find(event => event.name === "tradeSettled").data;
    },
  }));
  assert.deepEqual(index.status(), { pending: 0, lastPass: 100_000, confirmed: 1, failures: 0 });
  assert.deepEqual(settled.reason, { knockout: {} });
  assert.equal(beforeShort, await ledgerSum() + BigInt(settled.keeperReward.toString()));
  assert.equal(await read(position(2)), null);
}

module.exports = { checkLiveOracle };
