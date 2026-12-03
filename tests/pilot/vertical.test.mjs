import assert from "node:assert/strict";
import { test } from "node:test";
import { BN } from "@coral-xyz/anchor";
import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { FailedTransactionMetadata, TransactionMetadata } from "litesvm";
import { dardoEvents, dardoInstructions, marginAddress, marketAccounts, pilotBudgetAddress, traderAccounts } from "../../packages/sdk/instructions.ts";
import { PILOT_MARKET_VERSION, pilotCapacity, pilotInstructions } from "../../packages/sdk/pilot.ts";
import { runKeeper } from "../../packages/sdk/keeper.ts";
import { quote, U64_MAX } from "../../packages/sdk/quote.ts";
import { createSvm } from "../support/litesvm.cjs";

const SOL = 1_000_000_000n;
const MARK = 1_000_000_000_000_000_000n;
const QUOTE_MINT = new PublicKey("So11111111111111111111111111111111111111112");
const bn = n => new BN(n.toString());
const value = n => BigInt(n.toString());
const systemProgram = SystemProgram.programId;

test("candidate SBPFv3 executes liability admission, owner and permissionless settlement", async t => {
  const svm = createSvm();
  svm.warpToSlot(1n);
  const client = dardoInstructions({});
  const pilot = pilotInstructions({});
  const program = pilot.program;
  svm.addProgramFromFile(program.programId, "target/gate4d/adaptive_perps.so");
  const admin = Keypair.generate();
  const risk = Keypair.generate();
  const publisher = Keypair.generate();
  const alice = Keypair.generate();
  const bob = Keypair.generate();
  const keeper = Keypair.generate();
  const delegate = Keypair.generate();
  for (const [actor, amount] of [[admin, 1100n], [risk, 1n], [publisher, 1n], [alice, 500n], [bob, 500n], [keeper, 1n], [delegate, 1n]]) {
    assert.ok(svm.airdrop(actor.publicKey, amount * SOL) instanceof TransactionMetadata);
  }
  const [config, bump] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
  const derive = (name, ...seeds) => PublicKey.findProgramAddressSync(
    [Buffer.from(name), ...seeds.map(seed => seed instanceof PublicKey ? seed.toBuffer() : seed)],
    program.programId,
  )[0];
  const data = await program.coder.accounts.encode("globalConfig", {
    admin: admin.publicKey, riskAuthority: risk.publicKey, maxLeverage: 100, bump,
  });
  svm.setAccount(config, { data, owner: program.programId, executable: false,
    lamports: Number(svm.minimumBalanceForRentExemption(BigInt(data.length))) });
  const read = (name, account) => program.coder.accounts.decode(name, svm.getAccount(account).data);
  const cu = new Map();
  let time = 2_000_000_000n;
  function setClock(stamp) {
    const clock = svm.getClock();
    clock.unixTimestamp = stamp;
    svm.setClock(clock);
  }
  function tx(actor, instructions, signers = []) {
    svm.expireBlockhash();
    const transaction = new Transaction({ feePayer: actor.publicKey, recentBlockhash: svm.latestBlockhash() })
      .add(...[instructions].flat());
    transaction.sign(actor, ...signers);
    return transaction;
  }
  function send(actor, instructions, signers) {
    const result = svm.sendTransaction(tx(actor, instructions, signers));
    assert.ok(result instanceof TransactionMetadata, result.meta?.().logs().join("\n"));
    const name = result.logs().find(line => line.startsWith("Program log: Instruction: "))?.split(": ").at(-1);
    if (name && result.computeUnitsConsumed() > (cu.get(name) ?? 0n)) cu.set(name, result.computeUnitsConsumed());
    return [...dardoEvents(result.logs(), client)][0]?.data;
  }
  function reject(actor, instructions, error, signers) {
    const result = svm.sendTransaction(tx(actor, instructions, signers));
    assert.ok(result instanceof FailedTransactionMetadata);
    assert.match(result.meta().logs().join("\n"), error);
  }
  const ix = (name, args, accounts) => program.methods[name](...args).accountsStrict(accounts).instruction();
  setClock(time);
  const initGlobal = await pilot.initializeEnvelope(484n * SOL, admin.publicKey, risk.publicKey);
  const wrongGlobal = await pilot.initializeEnvelope(SOL, admin.publicKey, alice.publicKey);
  reject(admin, wrongGlobal, /ConstraintHasOne/, [alice]);
  send(admin, initGlobal, [risk]);
  reject(admin, initGlobal, /already in use/, [risk]);

  async function propose() {
    const mint = Keypair.generate().publicKey;
    const market = derive("market", mint, QUOTE_MINT, Buffer.from([PILOT_MARKET_VERSION, 0]));
    send(alice, await ix("proposeMarket", [mint, PILOT_MARKET_VERSION], { config, market, proposer: alice.publicKey, systemProgram }));
    return market;
  }
  async function venue(cap, capital) {
    const market = await propose();
    const accounts = marketAccounts(market, "pilot");
    const { book, lpVault, marginVault, feeVault, feed } = accounts;
    const budgetKey = pilotBudgetAddress(market);
    const initialize = await pilot.initializeMarket(market, admin.publicKey, risk.publicKey, publisher.publicKey, cap, capital);
    const wrong = await pilot.initializeMarket(market, admin.publicKey, risk.publicKey, publisher.publicKey, cap, cap - 1n);
    reject(admin, wrong, /RiskLimit/, [risk]);
    assert.equal(svm.getAccount(book), null);
    send(admin, initialize, [risk]);
    reject(admin, initialize, /already in use/, [risk]);
    const users = [alice, bob, publisher];
    for (const user of users) {
      const owner = user.publicKey;
      const userMargin = marginAddress(market, owner);
      send(user, await ix("initializeUserMargin", [], { book, userMargin, owner, systemProgram }));
      const deposit = await ix("depositMargin", [bn(user === publisher ? SOL / 4n : 210n * SOL)], {
        book, marginVault, userMargin, owner, systemProgram,
      });
      reject(user, deposit, /RiskLimit/);
      deposit.keys.push({ pubkey: budgetKey, isSigner: false, isWritable: false });
      send(user, deposit);
    }
    let sequence = 0n;
    const activation = await ix("activateMarket", [], { config, book, lpVault, feed, admin: admin.publicKey });
    reject(admin, activation, /Warmup/);
    const observation = (mark, attrs = {}) => ({
      sourceSlot: sequence + 1n, timestamp: time, sequence: sequence + 1n, mark, ...attrs,
    });
    async function price(mark = MARK, attrs = {}, seconds = 5n) {
      time += seconds;
      setClock(time);
      const event = send(publisher, await pilot.publishSyntheticPrice(market, publisher.publicKey, observation(mark, attrs)));
      sequence++;
      return event.status;
    }
    async function warmup() {
      for (let i = 0; i < 63; i++) await price();
      assert.equal(read("priceFeed", feed).status, 1);
    }
    const nextNonce = owner => value(read("userMargin", marginAddress(market, owner.publicKey)).nextNonce);
    const open = (owner, margin, leverage, side = "long", nonce = nextNonce(owner)) => client.open(market, owner.publicKey, side, margin, leverage, {
      nonce, sequence, limitPrice: side === "long" ? MARK * 2n : MARK / 2n, expiresAtSlot: U64_MAX, maxOpenFee: margin,
    }, "pilot");
    const close = (owner, nonce, minPayout = 0n) => client.close(market, owner.publicKey, nonce, {
      sequence, expiresAtSlot: U64_MAX, minPayout,
    }, "pilot");
    const settle = (owner, nonce, actor = keeper) => client.settle(market, owner.publicKey, nonce, actor.publicKey, "pilot");
    const position = (owner, nonce) => traderAccounts(market, owner.publicKey, nonce).position;
    const budget = () => read("pilotBudget", budgetKey);
    const ledger = () => read("marketBook", book);
    const lpAccounts = { book, lpVault, lpPosition: derive("lp-position", market, admin.publicKey),
      owner: admin.publicKey, systemProgram };
    const vaultSum = () => [lpVault, marginVault, feeVault].reduce((sum, key) => sum + BigInt(svm.getAccount(key).lamports), 0n);
    const state = () => ({ ledger: ledger(), budget: budget(), cash: vaultSum() });
    return { market, accounts, activation, observation, price, warmup, open, close, settle, position,
      budget, ledger, lpAccounts, vaultSum, state, nextNonce, feed, book };
  }

  const market = await venue(480n * SOL, 1000n * SOL);
  const small = await venue(4n * SOL, 8n * SOL);
  const rejected = await propose();
  const rejectedAccounts = marketAccounts(rejected, "pilot");
  const globalBefore = read("pilotEnvelope", pilot.envelope);
  reject(admin, await pilot.initializeMarket(rejected, admin.publicKey, risk.publicKey, publisher.publicKey, 1n, SOL), /RiskLimit/, [risk]);
  assert.deepEqual(read("pilotEnvelope", pilot.envelope), globalBefore);
  assert.equal(svm.getAccount(rejectedAccounts.book), null);
  assert.equal(svm.getAccount(pilotBudgetAddress(rejected)), null);
  assert.equal(value(globalBefore.allocated), 484n * SOL);

  const unauthorized = await pilot.publishSyntheticPrice(market.market, alice.publicKey, market.observation(MARK));
  reject(alice, unauthorized, /ConstraintHasOne/);
  const injected = await pilot.publishSyntheticPrice(market.market, publisher.publicKey, market.observation(MARK));
  injected.keys[0].pubkey = small.feed;
  reject(publisher, injected, /ConstraintSeeds/);
  const legacyUpdate = await client.updatePrice(market.market, publisher.publicKey, {
    ...market.observation(MARK), network: "mainnet", pool: market.market,
    sourceProgram: program.programId, version: 1, depth: SOL, volatilityBps: 0, sourceValid: true,
  });
  reject(publisher, legacyUpdate, /WrongSource/);
  await market.warmup();
  send(admin, market.activation);
  let cash = market.vaultSum();
  for (const [owner, margin, leverage, side] of [
    [alice, SOL / 1000n, 25, "long"], [alice, SOL / 1000n, 25, "short"],
    [bob, SOL, 50, "short"], [bob, SOL, 50, "long"], [alice, SOL, 100, "long"],
    [bob, 10n * SOL, 100, "short"], [alice, 100n * SOL, 100, "long"],
  ]) {
    const nonce = market.nextNonce(owner);
    const opened = send(owner, await market.open(owner, margin, leverage, side, nonce));
    assert.equal(value(opened.notional), margin * BigInt(leverage));
    assert.equal(value(opened.reserve), 4n * margin);
    const closed = send(owner, await market.close(owner, nonce));
    const expected = quote({ margin, leverage: BigInt(leverage), entry: MARK, mark: MARK, side, permissionless: false,
      terms: { cap: 4n, openBps: 6n, closeBps: 6n, koBps: 8500n, rewardCap: SOL } });
    assert.equal(value(closed.payout), expected.payout);
    assert.equal(svm.getAccount(market.position(owner, nonce)), null);
  }
  assert.equal(market.vaultSum(), cash);

  reject(publisher, await market.open(publisher, 10_000n, 100), /PublisherConflict/);
  send(publisher, await client.initializeSession(market.market, publisher.publicKey));
  send(publisher, await client.authorizeSession(market.market, publisher.publicKey, 0n, delegate.publicKey, {
    expiresAtSlot: 200n, maxMargin: SOL / 10n, maxNotional: 10n * SOL, budget: SOL / 5n, maxLeverage: 100, maxOrders: 1,
    allowOpen: true, allowClose: true,
  }));
  const publisherSession = derive("session", marginAddress(market.market, publisher.publicKey));
  const grant = read("sessionGrant", publisherSession);
  reject(delegate, await client.openDelegated(market.market, publisher.publicKey, delegate.publicKey, delegate.publicKey,
    value(grant.generation), "long", 10_000n, 100, { nonce: 0n,
      sequence: value(read("priceFeed", market.feed).latest.sequence), expiresAtSlot: U64_MAX, limitPrice: MARK, maxOpenFee: SOL,
    }, "pilot"), /PublisherConflict/);
  assert.deepEqual(read("sessionGrant", publisherSession), grant);
  for (const [threshold, tier] of [[25, 100], [50, 50], [100, 25]]) {
    await market.price(MARK, { volatilityBps: threshold + 1 });
    reject(alice, await market.open(alice, SOL, tier), /RiskLimit/);
    await market.price(MARK, { volatilityBps: threshold });
    const nonce = market.nextNonce(alice);
    send(alice, await market.open(alice, SOL, tier, "long", nonce));
    send(alice, await market.close(alice, nonce));
  }
  await market.price();

  const big = market.nextNonce(alice);
  const opp = market.nextNonce(bob);
  send(alice, await market.open(alice, 100n * SOL, 100, "long", big));
  send(bob, await market.open(bob, 10n * SOL, 100, "short", opp));
  const atCap = market.nextNonce(bob);
  send(bob, await market.open(bob, 10n * SOL, 100, "short", atCap));
  assert.equal(value(market.ledger().reserved), 480n * SOL);
  assert.equal(value(market.ledger().longOi), 10_000n * SOL);
  assert.equal(value(market.ledger().shortOi), 2_000n * SOL);
  const full = market.state();
  reject(alice, await market.open(alice, 10_000n, 100), /RiskLimit/);
  assert.deepEqual(market.state(), full);
  const swapped = await market.close(alice, big);
  swapped.keys.at(-1).pubkey = pilotBudgetAddress(small.market);
  reject(alice, swapped, /RiskLimit/);
  const missing = await market.close(alice, big);
  missing.keys.pop();
  reject(alice, missing, /RiskLimit/);
  reject(admin, await ix("withdrawLp", [bn(650n * SOL), bn(0)], market.lpAccounts), /InsufficientUnreserved|Liquidity/);
  assert.deepEqual(market.state(), full);

  // A simulated 10% publisher jump cannot settle any trade. The 4% CAP
  // below is reached by small increments with complete time coverage.
  assert.deepEqual(await market.price(MARK * 110n / 100n), { halted: {} });
  reject(alice, await market.close(alice, big), /Halted/);
  reject(keeper, await market.settle(bob, opp), /Halted/);
  assert.deepEqual(market.state(), full);
  assert.deepEqual(await market.price(MARK, { sourceValid: false }), { halted: {} });
  await market.warmup();
  for (let step = 1; step <= 8; step++) await market.price(MARK * BigInt(1000 + step) / 1000n);
  const snapshot = async keys => keys.map(key => svm.getAccount(key));
  const keeperOptions = (owner, nonce) => ({
    client, actor: keeper.publicKey, mode: "pilot", snapshot,
    candidates: [{ market: market.market, owner: owner.publicKey, nonce }],
    preflight: async instruction => !(svm.simulateTransaction(tx(keeper, instruction)) instanceof FailedTransactionMetadata),
  });
  let ko;
  assert.deepEqual(await runKeeper({ ...keeperOptions(bob, opp),
    submit: async instruction => { ko = send(keeper, instruction); },
  }), ["submitted"]);
  assert.deepEqual(ko.reason, { knockout: {} });
  assert.equal(value(market.budget().spent), 0n);
  assert.equal(value(ko.keeperReward), 10_000_000n);
  for (let step = 9; step <= 40; step++) await market.price(MARK * BigInt(1000 + step) / 1000n);
  let cap;
  assert.deepEqual(await runKeeper({ ...keeperOptions(alice, big),
    submit: async instruction => { cap = send(keeper, instruction); },
  }), ["submitted"]);
  assert.deepEqual(cap.reason, { cap: {} });
  assert.equal(value(cap.pnl), 400n * SOL);
  assert.equal(value(market.budget().spent), 400n * SOL);
  assert.deepEqual((send(keeper, await market.settle(bob, atCap))).reason, { knockout: {} });
  assert.deepEqual(await runKeeper({ ...keeperOptions(alice, big), submit: async () => assert.fail() }), ["missing"]);
  assert.equal(cash, market.vaultSum() + value(ko.keeperReward));

  await small.warmup();
  send(admin, small.activation);
  cash = small.vaultSum();
  const smallWinner = small.nextNonce(alice);
  send(alice, await small.open(alice, SOL, 100, "long", smallWinner));
  const before = small.state();
  await small.price(MARK * 1001n / 1000n);
  reject(alice, await small.close(alice, smallWinner, 100n * SOL), /QuoteLimit/);
  assert.deepEqual(small.state(), before);
  setClock(time + 16n);
  reject(alice, await small.close(alice, smallWinner), /Halted/);
  assert.deepEqual(small.state(), before);
  await small.price(MARK * 1001n / 1000n, {}, 20n);
  for (let step = 0; step < 62; step++) await small.price(MARK * 1001n / 1000n);
  const withdrawTooMuch = await ix("withdrawMargin", [bn(1000n * SOL)], {
    book: small.book, userMargin: marginAddress(small.market, alice.publicKey),
    marginVault: small.accounts.marginVault, owner: alice.publicKey, systemProgram,
  });
  const closeWinner = await small.close(alice, smallWinner);
  reject(alice, [closeWinner, withdrawTooMuch], /InsufficientBalance/);
  assert.deepEqual(small.state(), before);
  assert.ok(svm.getAccount(small.position(alice, smallWinner)));
  send(alice, closeWinner);
  assert.equal(value(small.budget().spent), SOL / 10n);
  assert.equal(cash, small.vaultSum());

  const margin = marginAddress(small.market, alice.publicKey);
  send(alice, await client.initializeSession(small.market, alice.publicKey));
  send(alice, await client.authorizeSession(small.market, alice.publicKey, 0n, delegate.publicKey, {
    expiresAtSlot: 200n, maxMargin: SOL, maxNotional: 100n * SOL, budget: 10n * SOL, maxLeverage: 100, maxOrders: 5,
    allowOpen: true, allowClose: true,
  }));
  const session = derive("session", margin);
  const storedSession = read("sessionGrant", session);
  const noCapacity = await client.openDelegated(small.market, alice.publicKey, delegate.publicKey, delegate.publicKey,
    value(storedSession.generation), "long", SOL, 100, { nonce: small.nextNonce(alice),
      sequence: value(read("priceFeed", small.feed).latest.sequence), expiresAtSlot: U64_MAX, limitPrice: 2n * MARK, maxOpenFee: SOL,
    }, "pilot");
  reject(delegate, noCapacity, /RiskLimit/);
  assert.deepEqual(read("sessionGrant", session), storedSession);
  assert.equal(value(market.budget().spent), 400n * SOL);

  const available = pilotCapacity({ capital: value(small.ledger().lpCapital), cap: 4n * SOL,
    spent: SOL / 10n, reserved: 0n, uncertaintyBps: 0, globalMax: 100, marketMax: 100, leverage: 100 });
  assert.equal(available.maxMargin, 975_000_000n);
  send(admin, await ix("withdrawLp", [bn(7n * SOL), bn(0)], small.lpAccounts));
  reject(bob, await small.open(bob, available.maxMargin, 100), /RiskLimit/);
  const book = small.ledger();
  const deposit = SOL * 80n;
  const lpDeposit = await ix("depositLp", [bn(deposit), bn(0)], small.lpAccounts);
  reject(admin, lpDeposit, /RiskLimit/);
  lpDeposit.keys.push({ pubkey: pilotBudgetAddress(small.market), isSigner: false, isWritable: false });
  send(admin, lpDeposit);
  assert.ok(value(small.ledger().lpCapital) > value(book.lpCapital));
  reject(bob, await small.open(bob, available.maxMargin + 1n, 100), /RiskLimit/);
  const boundary = small.nextNonce(bob);
  send(bob, await small.open(bob, available.maxMargin, 100, "short", boundary));
  await small.price(MARK * 1002n / 1000n);
  send(bob, await small.close(bob, boundary));
  assert.equal(value(small.budget().spent), SOL / 10n);
  assert.equal(value(small.ledger().reserved), 0n);

  const exitNonce = small.nextNonce(alice);
  const liveSequence = value(read("priceFeed", small.feed).latest.sequence);
  send(delegate, await client.openDelegated(small.market, alice.publicKey, delegate.publicKey, delegate.publicKey,
    value(storedSession.generation), "long", SOL / 2n, 100, { nonce: exitNonce,
      sequence: liveSequence, expiresAtSlot: U64_MAX, limitPrice: MARK * 2n, maxOpenFee: SOL,
    }, "pilot"));

  // This upgrade rehearsal swaps only the executable. Existing state is retained.
  svm.addProgramFromFile(program.programId, "target/gate4d/exit/adaptive_perps.so");
  reject(bob, await small.open(bob, 10_000n, 100), /RiskLimit/);
  reject(admin, small.activation, /RiskLimit/);
  await small.price(MARK * 1003n / 1000n);
  send(delegate, await client.closeDelegated(small.market, alice.publicKey, delegate.publicKey,
    value(storedSession.generation), exitNonce, { sequence: value(read("priceFeed", small.feed).latest.sequence),
      expiresAtSlot: U64_MAX, minPayout: 0n,
    }, "pilot"));
  const finalBudget = value(small.budget().spent);
  assert.ok(finalBudget > SOL / 10n && finalBudget < 4n * SOL);
  assert.equal(value(small.ledger().reserved), 0n);
  assert.equal(value(small.ledger().longOi), 0n);
  assert.equal(value(small.ledger().shortOi), 0n);

  // Even if the original executable is made to activate the flat pilot book,
  // its legacy risk engine sees a permanent 0x ceiling.
  svm.addProgramFromFile(program.programId, "target/deploy/adaptive_perps.so");
  send(admin, small.activation);
  reject(bob, await small.open(bob, 10_000n, 5), /RiskLimit/);

  t.diagnostic(`Peak CU ${[...cu].map(([name, units]) => `${name}=${units}`).join(", ")}`);
  t.diagnostic(`Account bytes envelope=${svm.getAccount(pilot.envelope).data.length}, budget=${svm.getAccount(pilotBudgetAddress(market.market)).data.length}, feed=${svm.getAccount(market.feed).data.length}, book=${svm.getAccount(market.book).data.length}`);
});
