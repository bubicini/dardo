const assert = require("node:assert/strict");
const { BN } = require("@coral-xyz/anchor");
const { Keypair, PublicKey, SystemProgram } = require("@solana/web3.js");

const bn = x => new BN(String(x));
const SOL = 1_000_000_000n;
const MARK = 1_000_000_000_000_000_000n;
const DEADLINE = bn("18446744073709551615");
const DEBIT = 1_006_000_000n;

async function checkSessions({
  program, send, reject, read, fund, rent, currentSlot, advanceSlot,
  owner, lp, marginAccounts, lpAccounts, primary, config, oracle, other, view,
}) {
  const [a, b, sponsor, fees] = Array.from({ length: 4 }, () => Keypair.generate());
  for (const signer of [a, b, sponsor, fees]) await fund(signer, SOL);
  const { userMargin } = marginAccounts;
  const { book, feed, marginVault, feeVault, lpVault } = primary;
  const derive = (prefix, ...keys) => PublicKey.findProgramAddressSync(
    [Buffer.from(prefix), ...keys.map(key => key instanceof PublicKey ? key.toBuffer() : key)], program.programId,
  )[0];
  const { dardoInstructions } = await import("../../packages/sdk/instructions.ts");
  const sdk = dardoInstructions(program.provider);
  const state = program.coder.accounts.decode("marketBook", Buffer.from((await read(book)).data));
  const session = derive("session", userMargin);
  const systemProgram = SystemProgram.programId;
  const manager = { userMargin, owner: owner.publicKey, session };
  const ix = (name, args, accounts) => program.methods[name](...args).accountsStrict(accounts).instruction();
  const call = async (signer, name, args, accounts) => send(signer, await ix(name, args, accounts));
  await call(lp, "depositLp", [bn(50n * SOL), bn(50n * SOL)], lpAccounts);
  await call(owner, "depositMargin", [bn(3n * SOL)], marginAccounts);
  await send(owner, await sdk.initializeSession(state.market, owner.publicKey));

  const otherBook = await read(other.book);
  const market = program.coder.accounts.decode("marketBook", Buffer.from(otherBook.data)).market;
  const otherMargin = derive("user-margin", market, owner.publicKey);
  const otherSession = derive("session", otherMargin);
  await call(owner, "initializeUserMargin", [], { book: other.book, owner: owner.publicKey, userMargin: otherMargin, systemProgram });
  await call(owner, "initializeSession", [], { owner: owner.publicKey, userMargin: otherMargin, session: otherSession, systemProgram });

  const current = async () => program.coder.accounts.decode("sessionGrant", Buffer.from((await read(session)).data));
  const balance = async key => BigInt((await read(key)).lamports);
  const aggregate = async () => (await Promise.all([lpVault, marginVault, feeVault].map(balance))).reduce((a, b) => a + b);
  const slot = async () => BigInt(await currentSlot());
  const limits = (expires, options = {}) => ({
    expiresAtSlot: bn(expires), maxMargin: bn(SOL), maxNotional: bn(10n * SOL),
    maxLeverage: 10, budget: bn(DEBIT), maxOrders: 3, allowOpen: true, allowClose: true, ...options,
  });
  const authorize = (generation, delegate, permission) => ix("authorizeSession", [bn(generation), delegate.publicKey, permission], manager);
  const ttl = await slot() + 1000n;
  const oldAuth = await sdk.authorizeSession(state.market, owner.publicKey, 0n, a.publicKey, {
    expiresAtSlot: ttl, maxMargin: SOL, maxNotional: 10n * SOL, maxLeverage: 10,
    budget: DEBIT, maxOrders: 3, allowOpen: true, allowClose: true,
  });
  await send(owner, oldAuth);
  await reject(owner, oldAuth, /WrongGeneration/);
  if (view) await view(book, state.market, owner.publicKey, "session");
  let sequence = 4;
  async function refresh() {
    sequence++;
    await call(oracle, "publishFixturePrice", [bn(sequence), bn(MARK)], { feed, authority: oracle.publicKey });
  }
  await refresh();

  const position = nonce => derive("position", userMargin, bn(nonce).toArrayLike(Buffer, "le", 8));
  const trade = nonce => ({ ...primary, config, userMargin, position: position(nonce), owner: owner.publicKey,
    rentPayer: sponsor.publicKey, systemProgram });
  const openArgs = (nonce, margin = SOL, leverage = 10) => [
    { long: {} }, bn(margin), leverage,
    { nonce: bn(nonce), sequence: bn(sequence), limitPrice: bn(MARK), maxOpenFee: bn(SOL), expiresAtSlot: DEADLINE },
  ];
  const open = (actor, generation, nonce, margin, leverage, grant = session) => ix(
    "openDelegated", [...openArgs(nonce, margin, leverage), bn(generation)],
    { trade: trade(nonce), actor: actor.publicKey, session: grant },
  );
  const close = (actor, generation, nonce, min = 0n) => ix("closeDelegated", [
    bn(nonce), { sequence: bn(sequence), expiresAtSlot: DEADLINE, minPayout: bn(min) }, bn(generation),
  ], { trade: { book, feed, userMargin, lpVault, feeVault, marginVault, position: position(nonce),
    owner: owner.publicKey, actor: actor.publicKey }, session });

  await reject(fees, await open(b, 1, 3), /WrongDelegate/, [sponsor, b]);
  await reject(fees, await open(a, 1, 3, SOL, 10, otherSession), /ConstraintSeeds/, [sponsor, a]);
  await reject(fees, await open(a, 1, 3, SOL + 1n), /Limit/, [sponsor, a]);
  await reject(fees, await open(a, 1, 3, SOL, 11), /Limit/, [sponsor, a]);
  await reject(fees, await ix("openPosition", openArgs(3), trade(3)), /WrongAuthority/, [sponsor]);
  await reject(fees, await ix("withdrawMargin", [bn(1)], { ...marginAccounts, owner: a.publicKey }),
    /ConstraintSeeds|ConstraintHasOne/, [a]);

  await call(owner, "withdrawMargin", [bn(2_500_000_000n)], marginAccounts);
  const checked = [session, userMargin, book, marginVault, feeVault, position(3)];
  const snapshot = () => Promise.all(checked.map(read));
  const beforeError = await snapshot();
  await reject(fees, await open(a, 1, 3), /InsufficientBalance/, [sponsor, a]);
  assert.deepEqual(await snapshot(), beforeError);
  await call(owner, "depositMargin", [bn(2_500_000_000n)], marginAccounts);
  await refresh();

  const cash = await aggregate();
  const sponsorBefore = await balance(sponsor.publicKey);
  const ownerBefore = await balance(owner.publicKey);
  const delegateBefore = await balance(a.publicKey);
  const feesBefore = await balance(fees.publicKey);
  await send(fees, await sdk.openDelegated(state.market, owner.publicKey, a.publicKey, sponsor.publicKey, 1n, "long", SOL, 10, {
    nonce: 3n, sequence: BigInt(sequence), limitPrice: MARK, maxOpenFee: SOL,
    expiresAtSlot: 18446744073709551615n,
  }, "fixture"), [sponsor, a]);
  const positionAccount = await read(position(3));
  const rentLamports = BigInt(await rent(positionAccount.data.length));
  assert.equal(await balance(sponsor.publicKey), sponsorBefore - rentLamports);
  assert.equal(await balance(owner.publicKey), ownerBefore);
  assert.equal(await balance(a.publicKey), delegateBefore);
  assert.ok(await balance(fees.publicKey) < feesBefore);
  assert.equal((await current()).spent.toString(), DEBIT.toString());
  assert.equal((await current()).orders, 1);

  const beforeClose = await snapshot();
  await reject(fees, await close(a, 1, 3, SOL), /QuoteLimit/, [a]);
  assert.deepEqual(await snapshot(), beforeClose);
  await send(fees, await sdk.closeDelegated(state.market, owner.publicKey, a.publicKey, 1n, 3n, {
    sequence: BigInt(sequence), expiresAtSlot: 18446744073709551615n, minPayout: 0n,
  }, "fixture"), [a]);
  assert.equal((await current()).spent.toString(), DEBIT.toString());
  assert.equal((await current()).orders, 2);
  assert.equal(await balance(owner.publicKey), ownerBefore + rentLamports);
  assert.equal(await balance(sponsor.publicKey), sponsorBefore - rentLamports);
  assert.equal(await balance(a.publicKey), delegateBefore);
  assert.equal(await aggregate(), cash);
  await reject(fees, await open(a, 1, 4), /Budget/, [sponsor, a]);

  await call(owner, "revokeSession", [bn(1)], manager);
  await reject(fees, await open(a, 1, 4), /WrongGeneration/, [sponsor, a]);
  await send(owner, await authorize(2, b, limits(ttl, { maxOrders: 1, allowOpen: false })));
  await reject(fees, await open(b, 3, 4), /Scope/, [sponsor, b]);
  // The owner can still open when the delegated grant allows only closes.
  await call(owner, "openPosition", openArgs(4), { ...trade(4), rentPayer: owner.publicKey });
  await call(owner, "openPosition", openArgs(5), { ...trade(5), rentPayer: owner.publicKey });
  await send(fees, await close(b, 3, 4), [b]);
  await reject(fees, await close(b, 3, 5), /OrderLimit/, [b]);
  await refresh();
  await call(owner, "closePosition", [bn(5), { sequence: bn(sequence), expiresAtSlot: DEADLINE, minPayout: bn(0) }],
    { book, feed, userMargin, lpVault, feeVault, marginVault, position: position(5),
      owner: owner.publicKey, actor: owner.publicKey });

  const expiration = await slot() + 14n;
  await send(owner, await authorize(3, a, limits(expiration)));
  await reject(fees, await open(a, 1, 6), /WrongGeneration/, [sponsor, a]);
  assert.equal((await current()).generation.toString(), "4");
  await advanceSlot(expiration);
  await refresh();
  await reject(fees, await open(a, 4, 6), /Expired/, [sponsor, a]);
  assert.equal(await read(position(6)), null);
  if (view) await view(book, state.market, owner.publicKey, "revoke", owner);
  else await send(owner, await sdk.revokeSession(state.market, owner.publicKey, 4n));
  assert.equal((await current()).generation.toString(), "5");
  assert.equal((await current()).active, false);
}

module.exports = { checkSessions };
