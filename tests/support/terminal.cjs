const assert = require("node:assert/strict");
const { BN, utils } = require("@coral-xyz/anchor");
const { Connection, Keypair, PublicKey, SystemProgram, Transaction } = require("@solana/web3.js");
const { FailedTransactionMetadata, TransactionMetadata } = require("litesvm");
const { createSvm } = require("./litesvm.cjs");

const SOL = 1_000_000_000n;
const genesis = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

async function createTerminalFixture() {
  const { DARDO_PROGRAM_ID, dardoInstructions, marketAccounts } = await import("../../packages/sdk/instructions.ts");
  const { MARKET, MINT, SOURCE_POOL, SOURCE_PROGRAM } = await import("../../apps/web/app/r07/live/devnet.ts");
  const { readTerminal } = await import("../../apps/web/app/r07/live/state.ts");
  const { encodeTerminal } = await import("../../apps/web/app/r07/live/wire.ts");
  const local = createSvm();
  local.addProgramFromFile(DARDO_PROGRAM_ID, "target/deploy/adaptive_perps.so");
  local.warpToSlot(1n);
  const owner = Keypair.generate();
  const other = Keypair.generate();
  const admin = Keypair.generate();
  const risk = Keypair.generate();
  const publisher = Keypair.generate();
  for (const key of [owner, other, admin, risk, publisher]) {
    assert.ok(local.airdrop(key.publicKey, 150n * SOL) instanceof TransactionMetadata);
  }

  const connectionFor = (fetch) => new Connection("http://127.0.0.1:1", { commitment: "confirmed", fetch });
  const statuses = new Map();
  const keys = new Map();
  const slot = () => Number(local.getClock().slot);
  const context = value => ({ context: { slot: slot() }, value });
  const bytes = ({ data, owner, ...rest }, slice = {}) => ({ ...rest, data: [
    data.subarray(slice.offset ?? 0, (slice.offset ?? 0) + (slice.length ?? data.length)).toString("base64"), "base64",
  ], owner: owner.toBase58(), rentEpoch: 0 });
  const sdk = dardoInstructions({ connection: connectionFor(undefined) });
  const { program } = sdk;
  const [config, bump] = PublicKey.findProgramAddressSync([Buffer.from("config")], DARDO_PROGRAM_ID);
  const data = await program.coder.accounts.encode("globalConfig", {
    admin: admin.publicKey, riskAuthority: risk.publicKey, maxLeverage: 10, bump,
  });
  local.setAccount(config, { data, owner: DARDO_PROGRAM_ID, executable: false,
    lamports: local.minimumBalanceForRentExemption(BigInt(data.length)) });
  function submit(tx) {
    assert.ok(tx.verifySignatures(), "LiteSVM must receive the exact signed wallet transaction");
    const result = local.sendTransaction(tx);
    const failed = result instanceof FailedTransactionMetadata;
    const signature = utils.bytes.bs58.encode(tx.signature);
    statuses.set(signature, { slot: slot(), confirmations: 1, confirmationStatus: "confirmed",
      status: failed ? { Err: "InstructionError" } : { Ok: null },
      err: failed ? { InstructionError: [0, "InvalidArgument"] } : null });
    for (const { publicKey } of tx.signatures) keys.set(publicKey.toBase58(), publicKey);
    for (const ix of tx.instructions) for (const { pubkey } of ix.keys) keys.set(pubkey.toBase58(), pubkey);
    assert.ok(!failed, result.meta?.().logs().join("\n"));
    return signature;
  }
  function signAndSend(actor, instructions, extra = [], renewBlockhash = true) {
    if (renewBlockhash) local.expireBlockhash();
    const tx = new Transaction({ feePayer: actor.publicKey, recentBlockhash: local.latestBlockhash() }).add(...instructions);
    tx.sign(actor, ...extra);
    return submit(tx);
  }
  const systemProgram = SystemProgram.programId;
  signAndSend(admin, [await program.methods.proposeMarket(MINT, 1).accountsStrict({
    config, market: MARKET, proposer: admin.publicKey, systemProgram,
  }).instruction()]);
  let now = 2_000_000_000n;
  const startClock = local.getClock();
  startClock.unixTimestamp = now;
  local.setClock(startClock);
  let sequence = 0n;
  signAndSend(admin, [await sdk.initializeLiveMarket(MARKET, admin.publicKey, risk.publicKey, {
    maxLeverage: 10, pool: SOURCE_POOL, sourceProgram: SOURCE_PROGRAM,
    publisher: publisher.publicKey, createdAt: now - 30_000n, network: "mainnet",
  })], [risk]);
  const { book, lpVault, marginVault, feeVault, feed } = marketAccounts(MARKET, "live");
  signAndSend(admin, [await sdk.initializeLp(MARKET, admin.publicKey),
    await sdk.changeLp(MARKET, admin.publicKey, "deposit", 80n * SOL, 80n * SOL)]);
  async function publish() {
    now += 5n;
    const clock = local.getClock();
    clock.unixTimestamp = now;
    local.setClock(clock);
    sequence++;
    signAndSend(publisher, [await sdk.updatePrice(MARKET, publisher.publicKey, {
      pool: SOURCE_POOL, sourceProgram: SOURCE_PROGRAM, network: "mainnet", version: 1,
      sourceSlot: 1000n + sequence, timestamp: now, sequence, mark: 1_000_000_000_000n,
      depth: 50n * SOL, volatilityBps: 0, sourceValid: true,
    })], [], false);
  }
  for (let i = 0; i < 63; i++) await publish();
  signAndSend(admin, [await program.methods.activateMarket().accountsStrict({
    config, book, lpVault, feed, admin: admin.publicKey,
  }).instruction()]);

  const fixture = { sent: 0, signed: 0, maskReceipt: false, wrongGenesis: false };
  function handle({ id, method, params = [] }, publicTransport = true) {
    if (publicTransport && fixture.failOwnerRead && method === "getAccountInfo") {
      return { jsonrpc: "2.0", id, error: { code: -32000, message: "Test RPC private diagnostic" } };
    }
    let result;
    switch (method) {
      case "getGenesisHash": result = publicTransport && fixture.wrongGenesis ? "wrong-cluster" : genesis; break;
      case "getProgramAccounts": {
        const opts = params[1];
        const matches = [...keys.values()].flatMap(pubkey => {
          const account = local.getAccount(pubkey);
          return account?.owner.toBase58() === params[0] && opts.filters.every(({ memcmp }) =>
            account.data.subarray(memcmp.offset, memcmp.offset + utils.bytes.bs58.decode(memcmp.bytes).length)
              .equals(Buffer.from(utils.bytes.bs58.decode(memcmp.bytes))))
            ? [{ pubkey: pubkey.toBase58(), account: bytes(account, opts.dataSlice) }] : [];
        });
        result = opts.withContext ? context(matches) : matches;
        break;
      }
      case "getMultipleAccounts":
        result = context(params[0].map(key => {
          const account = local.getAccount(new PublicKey(key));
          return account && bytes(account);
        }));
        break;
      case "getAccountInfo": {
        const account = local.getAccount(new PublicKey(params[0]));
        result = context(account && bytes(account));
        break;
      }
      case "getMinimumBalanceForRentExemption":
        result = Number(local.minimumBalanceForRentExemption(BigInt(params[0]))); break;
      case "getLatestBlockhash":
        local.expireBlockhash();
        result = context({ blockhash: local.latestBlockhash(), lastValidBlockHeight: 150 });
        break;
      case "getFeeForMessage": result = context(5000); break;
      case "getSlot": result = slot(); break;
      case "getBlockHeight": result = 100; break;
      case "getSignatureStatuses":
        result = context(params[0].map(signature => fixture.maskReceipt ? null : statuses.get(signature) ?? null));
        break;
      case "simulateTransaction": {
        if (publicTransport && fixture.failUnsignedSimulation && !params[1].sigVerify) {
          result = context({ err: { InstructionError: [0, "InvalidArgument"] }, logs: [], unitsConsumed: 1 });
          break;
        }
        const tx = Transaction.from(Buffer.from(params[0], "base64"));
        if (!tx.signature) tx.sign(tx.feePayer.equals(owner.publicKey) ? owner : other);
        const simulated = local.simulateTransaction(tx);
        const failed = simulated instanceof FailedTransactionMetadata;
        result = context({
          err: failed ? { InstructionError: [0, "InvalidArgument"] } : null,
          logs: simulated.meta().logs(),
          unitsConsumed: 1,
        });
        break;
      }
      case "sendTransaction":
        fixture.sent++;
        result = submit(Transaction.from(Buffer.from(params[0], "base64")));
        if (fixture.ambiguousSend) {
          fixture.ambiguousSend = false;
          return { jsonrpc: "2.0", id, error: { code: -32000, message: "Response lost after local submission" } };
        }
        break;
      default: throw new Error(`Unexpected terminal RPC method ${method}`);
    }
    return { jsonrpc: "2.0", id, result };
  }

  const connection = connectionFor(async (_url, options) =>
    Response.json(handle(JSON.parse(options.body), false)));
  const state = (address = owner.publicKey) => readTerminal(connection, address);
  Object.assign(fixture, {
    owner, other, handle, state, publish, local, book, market: MARKET,
    advanceSlots(offset) {
      const clock = local.getClock();
      clock.slot += BigInt(offset);
      local.setClock(clock);
    },
    async updateBook(fields) {
      const account = local.getAccount(book);
      const previous = program.coder.accounts.decode("marketBook", account.data);
      const data = await program.coder.accounts.encode("marketBook", {
        ...previous, ...Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, new BN(String(value))])),
      });
      local.setAccount(book, { ...account, data });
    },
    vaultBalances() {
      const rent = local.minimumBalanceForRentExemption(40n);
      const spendable = key => BigInt(local.getAccount(key).lamports) - rent;
      return { lp: spendable(lpVault), margin: spendable(marginVault), fees: spendable(feeVault) };
    },
    async snapshot(ownerAddress) {
      return encodeTerminal(await state(ownerAddress ? new PublicKey(ownerAddress) : null));
    },
    async initializeMargin(deposit = 0n) {
      signAndSend(owner, [await sdk.initializeMargin(MARKET, owner.publicKey)]);
      if (deposit) signAndSend(owner, [await sdk.changeMargin(MARKET, owner.publicKey, "deposit", deposit)]);
    },
    async authorizeSession() {
      const delegate = Keypair.generate().publicKey;
      signAndSend(owner, [await sdk.initializeSession(MARKET, owner.publicKey)]);
      signAndSend(owner, [await sdk.authorizeSession(MARKET, owner.publicKey, 0n, delegate, {
        expiresAtSlot: 1000n, maxMargin: SOL, maxNotional: SOL, budget: 2n * SOL,
        maxLeverage: 1, maxOrders: 2, allowOpen: true, allowClose: true,
      })]);
    },
  });
  return fixture;
}

async function attachTerminal(page, fixture, { names = ["Phantom", "Solflare"], local = false } = {}) {
  const { installStandardWallets, accountFixture } = require("./standard-wallet.cjs");
  await page.exposeBinding("signTerminalTestTransaction", async (_source, packet, address, mutate) => {
    fixture.signed++;
    if (fixture.publishOnSign) {
      fixture.publishOnSign = false;
      await fixture.publish();
    }
    if (fixture.advanceOnSign) {
      fixture.advanceSlots(fixture.advanceOnSign);
      fixture.advanceOnSign = 0;
    }
    const tx = Transaction.from(Buffer.from(packet));
    const signer = address === fixture.owner.publicKey.toBase58() ? fixture.owner : fixture.other;
    assert.equal(tx.feePayer.toBase58(), signer.publicKey.toBase58());
    if (mutate) tx.recentBlockhash = Keypair.generate().publicKey.toBase58();
    tx.sign(signer);
    return [...tx.serialize()];
  });
  await page.addInitScript(installStandardWallets, {
    owner: accountFixture(fixture.owner.publicKey), other: accountFixture(fixture.other.publicKey),
    names, local, binding: "signTerminalTestTransaction",
  });
  await page.route("https://api.devnet.solana.com/", async route => {
    const request = route.request().postDataJSON();
    await fixture.beforeRpc?.(request);
    await route.fulfill({ json: fixture.handle(request),
      headers: { "Access-Control-Allow-Origin": "*" } });
  });
  await page.route("**/api/terminal*", async route => {
    const owner = new URL(route.request().url()).searchParams.get("owner");
    await route.fulfill({ body: await fixture.snapshot(owner), contentType: "application/json" });
  });
}

module.exports = { createTerminalFixture, attachTerminal };
