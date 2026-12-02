const { checkSessions } = require("./sessions.cjs");
const assert = require("node:assert/strict");
const { BN } = require("@coral-xyz/anchor");
const { Keypair, PublicKey, SystemProgram } = require("@solana/web3.js");

const SOL = 1_000_000_000n;
const QUOTE = new PublicKey("So11111111111111111111111111111111111111112");
const fixture = require("../fixtures/gate3a-market.json");
const FIXTURE_ENTRY = fixture.prices[0].mark;
const bn = (value) => new BN(value.toString());
const unsigned = (amount) => BigInt(`0x${amount.toString(16)}`);
const long = { long: {} };
const short = { short: {} };

async function runVertical({ program, send, reject, read, fund, config, admin, risk, rent, setStale, view, readMany, currentSlot, advanceSlot, fixtureDisabled = false }) {
  const { dardoInstructions, dardoEvents } = await import("../../packages/sdk/instructions.ts");
  const { fixtureOracle } = await import("../../packages/sdk/fixture-oracle.ts");
  const { parsePriceReplay } = await import("../../packages/sdk/replay.ts");
  const { runFixtureKeeper } = await import("../../packages/sdk/keeper.ts");
  const client = dardoInstructions(program.provider);
  const replay = parsePriceReplay(fixture);
  const lp = Keypair.generate();
  const owner = Keypair.generate();
  const keeper = Keypair.generate();
  const oracle = Keypair.generate();
  for (const signer of [admin, lp, owner, keeper, oracle, risk]) await fund(signer, 120n * SOL);

  const systemProgram = SystemProgram.programId;
  const derive = (name, ...seeds) => PublicKey.findProgramAddressSync(
    [Buffer.from(name), ...seeds.map((seed) => seed instanceof PublicKey ? seed.toBuffer() : seed)],
    program.programId,
  )[0];
  const ix = (method, args, accounts) => program.methods[method](...args).accountsStrict(accounts).instruction();
  const call = async (signer, method, args, accounts) => send(signer, await ix(method, args, accounts));
  const fail = async (signer, method, args, accounts, pattern) =>
    reject(signer, await ix(method, args, accounts), pattern);
  const decode = async (name, address) => {
    const account = await read(address);
    assert.ok(account, `Missing ${name}`);
    assert.ok(account.owner.equals(program.programId));
    return program.coder.accounts.decode(name, Buffer.from(account.data));
  };

  async function createMarket(checkAuthority) {
    const base = Keypair.generate().publicKey;
    const market = derive("market", base, QUOTE, Buffer.from([1, 0]));
    await call(lp, "proposeMarket", [base, 1], { config, market, proposer: lp.publicKey, systemProgram });
    const accounts = {
      book: derive("market-book", market),
      lpVault: derive("lp-vault", market),
      marginVault: derive("margin-vault", market),
      feeVault: derive("fee-vault", market),
      feed: derive("fixture-feed", market),
    };
    const init = { config, market, ...accounts, admin: admin.publicKey, systemProgram };
    if (checkAuthority) {
      await fail(lp, "initializeMarketVaults", [100, oracle.publicKey], { ...init, admin: lp.publicKey }, /ConstraintHasOne/);
      assert.equal(await read(accounts.book), null);
    }
    if (fixtureDisabled) {
      await fail(admin, "initializeMarketVaults", [100, oracle.publicKey], init, /FixturesDisabled/);
      assert.ok((await Promise.all(Object.values(accounts).map(read))).every(account => account === null));
      return null;
    }
    await call(admin, "initializeMarketVaults", [100, oracle.publicKey], init);
    return accounts;
  }

  const primary = await createMarket(true);
  if (fixtureDisabled) return;
  const other = await createMarket(false);
  const { book, lpVault, marginVault, feeVault, feed } = primary;
  const market = (await decode("marketBook", book)).market;
  const userMargin = derive("user-margin", market, owner.publicKey);
  const lpPosition = derive("lp-position", market, lp.publicKey);
  const marginAccounts = { book, userMargin, marginVault, owner: owner.publicKey, systemProgram };
  const lpAccounts = { book, lpPosition, lpVault, owner: lp.publicKey, systemProgram };
  const governance = { config, book, lpVault, feed, admin: admin.publicKey };

  await call(owner, "initializeUserMargin", [], { book, userMargin, owner: owner.publicKey, systemProgram });
  await call(lp, "initializeLpPosition", [], { book, lpPosition, owner: lp.publicKey, systemProgram });

  const vaultRent = BigInt(await rent(40));
  const spendable = async (address) => BigInt((await read(address)).lamports) - vaultRent;
  const snapshot = async (...addresses) => Promise.all(addresses.map(read));
  const isolated = await snapshot(...Object.values(other));
  const cash = async () => (await Promise.all([lpVault, marginVault, feeVault].map(spendable))).reduce((sum, amount) => sum + amount, 0n);
  const marginAccount = () => decode("userMargin", userMargin);

  async function check({ capital, reserved, free, locked, fees, longOi = 0n, shortOi = 0n, donation = 0n }) {
    const state = await decode("marketBook", book);
    for (const [field, value] of Object.entries({
      lpCapital: capital, reserved, totalFree: free, totalLocked: locked, protocolFees: fees, longOi, shortOi,
    })) assert.equal(unsigned(state[field]), value, field);
    const margin = await marginAccount();
    assert.equal(unsigned(margin.free), free);
    assert.equal(unsigned(margin.locked), locked);
    assert.equal(await spendable(lpVault), capital + donation);
    assert.equal(await spendable(marginVault), free + locked);
    assert.equal(await spendable(feeVault), fees);
    assert.ok(reserved <= capital);
    assert.deepEqual(await snapshot(...Object.values(other)), isolated);
  }

  const publisher = fixtureOracle({
    client, market, authority: oracle.publicKey,
    submitConfirmed: async (instruction) => { await send(oracle, instruction); },
  });
  const publish = index => publisher.publish(replay[index]);
  await fail(lp, "publishFixturePrice", [bn(1), bn(FIXTURE_ENTRY)], { feed, authority: lp.publicKey }, /ConstraintHasOne/);
  await fail(oracle, "publishFixturePrice", [bn(1), bn(0)], { feed, authority: oracle.publicKey }, /InvalidPrice/);
  await publish(0);
  await fail(oracle, "publishFixturePrice", [bn(1), bn(FIXTURE_ENTRY)], { feed, authority: oracle.publicKey }, /WrongSequence/);
  await fail(admin, "activateMarket", [], governance, /RiskLimit/);
  await call(lp, "depositLp", [bn(100n * SOL), bn(100n * SOL)], lpAccounts);
  await call(owner, "depositMargin", [bn(10n * SOL)], marginAccounts);
  await call(admin, "activateMarket", [], governance);

  const donation = 123n;
  await send(lp, SystemProgram.transfer({ fromPubkey: lp.publicKey, toPubkey: lpVault, lamports: Number(donation) }));
  const position = (nonce) => derive("position", userMargin, bn(nonce).toArrayLike(Buffer, "le", 8));
  const intent = (nonce, sequence, extras = {}) => ({
    nonce: bn(nonce), sequence: bn(sequence), expiresAtSlot: bn("18446744073709551615"),
    limitPrice: bn(FIXTURE_ENTRY), maxOpenFee: bn(6_000_000), ...extras,
  });
  const openAccounts = (nonce) => ({ ...primary, config, userMargin, position: position(nonce), owner: owner.publicKey, rentPayer: owner.publicKey, systemProgram });
  const finishAccounts = (nonce, actor) => ({ ...primary, userMargin, position: position(nonce), owner: owner.publicKey, actor: actor.publicKey });
  const changed = () => snapshot(book, userMargin, lpVault, marginVault, feeVault);
  const initial = await changed();
  await fail(owner, "openPosition", [long, bn(SOL), 10, intent(0, 1, { expiresAtSlot: bn(0) })], openAccounts(0), /QuoteExpired/);
  await fail(owner, "openPosition", [long, bn(SOL), 10, intent(0, 1, { maxOpenFee: bn(0) })], openAccounts(0), /QuoteLimit/);
  await fail(owner, "openPosition", [short, bn(SOL), 10, intent(0, 1, { limitPrice: bn(BigInt(FIXTURE_ENTRY) + 1n) })], openAccounts(0), /QuoteLimit/);
  await fail(owner, "openPosition", [long, bn(SOL), 10, intent(0, 99)], openAccounts(0), /WrongSequence/);
  await fail(owner, "openPosition", [long, bn(20n * SOL), 10, intent(0, 1, { maxOpenFee: bn(SOL) })], openAccounts(0), /RiskLimit/);
  await fail(owner, "openPosition", [long, bn(SOL), 10, intent(0, 1)], { ...openAccounts(0), lpVault: other.lpVault }, /ConstraintSeeds/);
  assert.equal(await read(position(0)), null);
  assert.deepEqual(await changed(), initial);
  const openIx = await ix("openPosition", [long, bn(SOL), 10, intent(0, 1)], openAccounts(0));
  const invalidWithdrawal = await ix("withdrawMargin", [bn(10n * SOL)], marginAccounts);
  await reject(owner, [openIx, invalidWithdrawal], /InsufficientBalance/);
  assert.equal(await read(position(0)), null);
  assert.deepEqual(await changed(), initial);

  const openFromSdk = (side, nonce, sequence) => client.open(market, owner.publicKey, side, SOL, 10, {
    nonce, sequence, expiresAtSlot: 18446744073709551615n, limitPrice: BigInt(FIXTURE_ENTRY), maxOpenFee: 6_000_000n,
  });
  await send(owner, await openFromSdk("long", 0n, 1n));
  await send(owner, await openFromSdk("short", 1n, 1n));
  await check({ capital: 100n * SOL, reserved: 8n * SOL, free: 7_988_000_000n, locked: 2n * SOL,
    fees: 12_000_000n, longOi: 10n * SOL, shortOi: 10n * SOL, donation });
  assert.equal(await cash(), 110n * SOL + donation);
  if (view) await view(book, market, owner.publicKey);

  const opened = await changed();
  const candidate = nonce => ({ market, owner: owner.publicKey, nonce });
  const keeperCycle = (nonces, onSend, snapshot = readMany) => runFixtureKeeper({
    client, actor: keeper.publicKey, candidates: nonces.map(candidate),
    snapshot, submit: async (instruction) => onSend(await send(keeper, instruction)),
  });
  const unexpected = () => assert.fail("Keeper should not have submitted");
  assert.deepEqual(await keeperCycle([0n, 0n, 1n], unexpected), ["no-knockout", "no-knockout"]);
  assert.deepEqual(await keeperCycle([0n], unexpected, async (keys) => {
    const accounts = await readMany(keys);
    accounts[1] = await read(other.feed);
    if (accounts[1]) accounts[1] = { ...accounts[1], data: Buffer.from(accounts[1].data) };
    return accounts;
  }), ["invalid"]);
  await fail(lp, "withdrawLp", [bn(1), bn(0)], lpAccounts, /LiquidityLocked/);
  await fail(lp, "depositLp", [bn(SOL), bn(0)], lpAccounts, /LiquidityLocked/);
  await fail(owner, "withdrawMargin", [bn(8n * SOL)], marginAccounts, /InsufficientBalance/);
  await fail(keeper, "settlePosition", [bn(0)], finishAccounts(0, keeper), /NoKnockout/);
  await fail(keeper, "closePosition", [bn(0), { sequence: bn(1), expiresAtSlot: bn("18446744073709551615"), minPayout: bn(0) }],
    finishAccounts(0, keeper), /WrongAuthority/);
  await fail(keeper, "settlePosition", [bn(0)], { ...finishAccounts(0, keeper), feed: other.feed }, /InvalidFeed/);
  assert.deepEqual(await changed(), opened);

  if (setStale) {
    await setStale();
    assert.deepEqual(await keeperCycle([0n], unexpected), ["stale"]);
    await fail(keeper, "settlePosition", [bn(0)], finishAccounts(0, keeper), /StalePrice/);
    assert.deepEqual(await changed(), opened);
  }
  await call(risk, "pauseMarket", [], { config, book, authority: risk.publicKey });
  await fail(owner, "openPosition", [long, bn(SOL), 10, intent(2, 1)], openAccounts(2), /MarketPaused/);

  // Fixed fixture prices: +50% caps the long, +8.5% triggers fee-adjusted short KO.
  await publish(1);
  const ownerBefore = BigInt((await read(owner.publicKey)).lamports);
  const positionRent = BigInt((await read(position(0))).lamports);
  let longEvent;
  assert.deepEqual(await keeperCycle([0n, 0n], (result) => {
    longEvent = [...dardoEvents(result.logs, client)].find(event => event.name === "tradeSettled").data;
  }), ["submitted"]);
  assert.deepEqual(longEvent.reason, { cap: {} });
  assert.equal(longEvent.pnl.toString(), "4000000000");
  assert.equal(longEvent.keeperReward.toString(), "0");
  assert.ok(longEvent.feeVault.equals(feeVault));
  assert.equal(await read(position(0)), null);
  assert.equal(BigInt((await read(owner.publicKey)).lamports), ownerBefore + positionRent);
  await fail(keeper, "settlePosition", [bn(0)], finishAccounts(0, keeper), /AccountNotInitialized/);
  await publish(2);
  let shortEvent;
  assert.deepEqual(await keeperCycle([0n, 1n], (result) => {
    shortEvent = [...dardoEvents(result.logs, client)].find(event => event.name === "tradeSettled").data;
  }), ["missing", "submitted"]);
  assert.deepEqual(shortEvent.reason, { knockout: {} });
  assert.equal(shortEvent.pnl.toString(), "-850000000");
  assert.equal(shortEvent.keeperReward.toString(), "10000000");
  assert.equal(await read(position(1)), null);

  await check({ capital: 96_850_000_000n, reserved: 0n, free: 13_116_000_000n, locked: 0n,
    fees: 24_000_000n, donation });
  assert.equal(await cash() + 10_000_000n, 110n * SOL + donation);

  await publish(3);
  await call(admin, "activateMarket", [], governance);
  await fail(owner, "openPosition", [short, bn(SOL), 10, intent(0, 4)], openAccounts(0), /WrongNonce/);
  await call(owner, "openPosition", [short, bn(SOL), 10, intent(2, 4)], openAccounts(2));
  const voluntary = { sequence: bn(4), expiresAtSlot: bn("18446744073709551615"), minPayout: bn(995_000_000) };
  const beforeClose = await changed();
  await fail(owner, "closePosition", [bn(2), voluntary], finishAccounts(2, owner), /QuoteLimit/);
  assert.deepEqual(await changed(), beforeClose);
  await send(owner, await client.close(market, owner.publicKey, 2n, {
    sequence: 4n, expiresAtSlot: 18446744073709551615n, minPayout: 994_000_000n,
  }));

  await call(owner, "withdrawMargin", [bn(13_104_000_000n)], marginAccounts);
  await call(lp, "withdrawLp", [bn(100n * SOL), bn(96_850_000_000n)], lpAccounts);
  await check({ capital: 0n, reserved: 0n, free: 0n, locked: 0n, fees: 36_000_000n, donation });
  assert.equal((await marginAccount()).nextNonce.toString(), "3");
  assert.equal((await decode("lpPosition", lpPosition)).shares.toString(), "0");
  await checkSessions({
    program, send, reject, read, fund, rent, currentSlot, advanceSlot,
    owner, lp, marginAccounts, lpAccounts, primary, config, oracle, other, view,
  });
}

module.exports = { runVertical };
