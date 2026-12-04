const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { BN, utils } = require("@coral-xyz/anchor");
const { ComputeBudgetInstruction, ComputeBudgetProgram, Connection, Keypair, Message, PublicKey, SystemProgram, Transaction, TransactionInstruction } = require("@solana/web3.js");
const { FailedTransactionMetadata, TransactionMetadata } = require("litesvm");
const { createSvm } = require("./litesvm.cjs");

const SOL = 1_000_000_000n;
const lighthouse = "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95";
const lighthouseProgramData = "CJ5WEjifs4d77pEA9DpewppByFjHcAkNv3YYSuSoDk7c";
const loader = "BPFLoaderUpgradeab1e11111111111111111111111";
const genesis = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

async function createTerminalFixture(programArtifact = "target/deploy/adaptive_perps.so", features) {
  const { DARDO_PROGRAM_ID, dardoInstructions, marketAccounts } = await import("../../packages/sdk/instructions.ts");
  const { MARKET, MINT, SOURCE_POOL, SOURCE_PROGRAM } = await import("../../apps/web/app/r07/live/devnet.ts");
  const { marketIdentity } = await import("../../packages/sdk/market.ts");
  const { readTerminal } = await import("../../apps/web/app/r07/live/state.ts");
  const { encodeTerminal } = await import("../../apps/web/app/r07/live/wire.ts");
  const local = createSvm(features);
  local.addProgramFromFile(DARDO_PROGRAM_ID, programArtifact);
  const guardArtifact = process.env.DARDO_LIGHTHOUSE_ELF;
  let lighthouseAccounts;
  if (guardArtifact) {
    const elf = readFileSync(guardArtifact);
    assert.equal(createHash("sha256").update(elf).digest("hex"), "a89179ae024ac36aa5fc308251caa84cd0a3390ae66d8523514004a86d5148bb");
    local.addProgramFromFile(new PublicKey(lighthouse), guardArtifact);
    const program = Buffer.alloc(36);
    program.writeUInt32LE(2);
    new PublicKey(lighthouseProgramData).toBuffer().copy(program, 4);
    const deployment = Buffer.alloc(45);
    deployment.writeUInt32LE(3);
    deployment.writeBigUInt64LE(331168540n, 4);
    deployment[12] = 1;
    new PublicKey("W1ckNjLqZ2UoijogQj9rMCacdFtn6KJm3Caxs1oPgdx").toBuffer().copy(deployment, 13);
    lighthouseAccounts = new Map([
      [lighthouse, { data: program, executable: true }],
      [lighthouseProgramData, { data: Buffer.concat([deployment, elf]), executable: false }],
    ]);
  }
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
  const receipts = new Map();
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
    const message = tx.compileMessage();
    const balances = () => message.accountKeys.map(key => local.getAccount(key)?.lamports ?? 0);
    const preBalances = balances();
    const result = local.sendTransaction(tx);
    const failed = result instanceof FailedTransactionMetadata;
    const signature = utils.bytes.bs58.encode(tx.signature);
    statuses.set(signature, { slot: slot(), confirmations: 1, confirmationStatus: "confirmed",
      status: failed ? { Err: "InstructionError" } : { Ok: null },
      err: failed ? { InstructionError: [0, "InvalidArgument"] } : null });
    for (const { publicKey } of tx.signatures) keys.set(publicKey.toBase58(), publicKey);
    for (const ix of tx.instructions) for (const { pubkey } of ix.keys) keys.set(pubkey.toBase58(), pubkey);
    assert.ok(!failed, result.meta?.().logs().join("\n"));
    const postBalances = balances();
    const fee = preBalances.reduce((total, balance, index) => total + balance - postBalances[index], 0);
    receipts.set(signature, { slot: slot(), version: "legacy",
      transaction: {
        signatures: tx.signatures.map(({ signature }) => utils.bytes.bs58.encode(signature)),
        message: { ...message, accountKeys: message.accountKeys.map(key => key.toBase58()) },
      },
      meta: { err: null, fee, preBalances, postBalances, logMessages: result.logs() } });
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
  async function publish(mark = 1_000_000_000_000n, sourceValid = true) {
    now += 5n;
    const clock = local.getClock();
    clock.unixTimestamp = now;
    local.setClock(clock);
    sequence++;
    signAndSend(publisher, [await sdk.updatePrice(MARKET, publisher.publicKey, {
      pool: SOURCE_POOL, sourceProgram: SOURCE_PROGRAM, network: "mainnet", version: 1,
      sourceSlot: 1000n + sequence, timestamp: now, sequence, mark,
      depth: 50n * SOL, volatilityBps: 0, sourceValid,
    })], [], false);
  }
  for (let i = 0; i < 63; i++) await publish();
  signAndSend(admin, [await program.methods.activateMarket().accountsStrict({
    config, book, lpVault, feed, admin: admin.publicKey,
  }).instruction()]);

  const fixture = { sent: 0, signed: 0, maskReceipt: false, wrongGenesis: false, simulations: [], guardSimulations: [], guardSends: [], feeMessages: [], feeInjected: 0 };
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
          const guard = lighthouseAccounts?.get(key);
          if (guard) {
            const data = Buffer.from(guard.data);
            if (fixture.changedLighthouse && key === lighthouseProgramData) data[data.length - 1] ^= 1;
            return bytes({ ...guard, data, owner: new PublicKey(loader), lamports: 1 });
          }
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
        result = Number(local.minimumBalanceForRentExemption(BigInt(params[0]))) +
          (publicTransport && fixture.rentChanged && params[0] === 80 ? 1 : 0); break;
      case "getLatestBlockhash":
        local.expireBlockhash();
        result = context({ blockhash: local.latestBlockhash(), lastValidBlockHeight: 150 });
        break;
      case "getFeeForMessage": {
        const message = Message.from(Buffer.from(params[0], "base64"));
        let units = 0n, price = 0n;
        for (const ix of Transaction.populate(message).instructions.filter(ix => ix.programId.equals(ComputeBudgetProgram.programId))) {
          const type = ComputeBudgetInstruction.decodeInstructionType(ix);
          if (type === "SetComputeUnitLimit") units = BigInt(ComputeBudgetInstruction.decodeSetComputeUnitLimit(ix).units);
          if (type === "SetComputeUnitPrice") price = ComputeBudgetInstruction.decodeSetComputeUnitPrice(ix).microLamports;
        }
        const fee = 5000 * message.header.numRequiredSignatures + Number((units * price + 999999n) / 1000000n);
        fixture.feeMessages.push({ units: Number(units), price: Number(price), fee });
        result = context(fixture.feeUnavailable ? null : fee + (fixture.feeChanged ? 1 : 0));
        break;
      }
      case "getTransaction": {
        const receipt = receipts.get(params[0]);
        result = !receipt || fixture.missingTransaction ? null : fixture.wrongReceiptFee ?
          { ...receipt, meta: { ...receipt.meta, fee: receipt.meta.fee + 1 } } : receipt;
        break;
      }
      case "getBalance": result = context(local.getAccount(new PublicKey(params[0]))?.lamports ?? 0); break;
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
        const failure = simulated instanceof FailedTransactionMetadata ? simulated.err() : null;
        const units = Number(simulated.meta().computeUnitsConsumed());
        fixture.simulations.push({ units, signed: params[1].sigVerify, packetSize: Buffer.from(params[0], "base64").length });
        const guardIndex = tx.instructions.findIndex(ix => ix.programId.toBase58() === lighthouse);
        const failedIndex = failure?.index;
        if (guardIndex !== -1) fixture.guardSimulations.push({ wire: params[0], units, guardIndex, failedIndex });
        result = context({
          err: failure ? { InstructionError: [failedIndex ?? 0, "InvalidArgument"] } : null,
          logs: simulated.meta().logs(),
          unitsConsumed: units,
        });
        break;
      }
      case "sendTransaction":
        fixture.sent++;
        {
          fixture.sentWire = params[0];
          const tx = Transaction.from(Buffer.from(params[0], "base64"));
          if (tx.instructions.some(ix => ix.programId.toBase58() === lighthouse)) fixture.guardSends.push(params[0]);
          result = submit(tx);
        }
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
  const state = (address = owner.publicKey, minContextSlot, mint = MINT) => readTerminal(connection, address, minContextSlot, mint);
  async function addMarket(mint, oracle = Keypair.generate()) {
    const { market, pool, source } = marketIdentity(mint);
    const accounts = marketAccounts(market, "live");
    assert.ok(local.airdrop(oracle.publicKey, SOL) instanceof TransactionMetadata);
    signAndSend(admin, [await program.methods.proposeMarket(mint, 1).accountsStrict({
      config, market, proposer: admin.publicKey, systemProgram,
    }).instruction()]);
    signAndSend(admin, [await sdk.initializeLiveMarket(market, admin.publicKey, risk.publicKey, {
      maxLeverage: 10, pool, sourceProgram: SOURCE_PROGRAM,
      publisher: oracle.publicKey, createdAt: now - 30_000n, network: "mainnet",
    })], [risk]);
    signAndSend(admin, [await sdk.initializeLp(market, admin.publicKey),
      await sdk.changeLp(market, admin.publicKey, "deposit", 60n * SOL, 60n * SOL)]);
    let sequence = 0n;
    return {
      mint, market, pool, source, accounts, oracle,
      async publish(mark = 2_000_000_000_000n, depth = 50n * SOL) {
        sequence++;
        signAndSend(oracle, [await sdk.updatePrice(market, oracle.publicKey, {
          pool, sourceProgram: SOURCE_PROGRAM, network: "mainnet", version: 1,
          sourceSlot: 3000n + sequence, timestamp: now, sequence, mark,
          depth, volatilityBps: 0, sourceValid: true,
        })], [], false);
      },
      async activate() {
        signAndSend(admin, [await program.methods.activateMarket().accountsStrict({
          config, book: accounts.book, lpVault: accounts.lpVault, feed: accounts.feed, admin: admin.publicKey,
        }).instruction()]);
      },
    };
  }
  Object.assign(fixture, {
    owner, other, handle, state, publish, local, book, market: MARKET, connection, submit,
    addMarket, signAndSend, publisher,
    advanceSlots(offset) {
      const clock = local.getClock();
      clock.slot += BigInt(offset);
      local.setClock(clock);
    },
    setWalletLamports(lamports) {
      local.setAccount(owner.publicKey, { ...local.getAccount(owner.publicKey), lamports });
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
    async snapshot(ownerAddress, minContextSlot, mint) {
      return encodeTerminal(await state(ownerAddress ? new PublicKey(ownerAddress) : null, minContextSlot, mint));
    },
    async initializeMargin(deposit = 0n) {
      signAndSend(owner, [await sdk.initializeMargin(MARKET, owner.publicKey)]);
      if (deposit) signAndSend(owner, [await sdk.changeMargin(MARKET, owner.publicKey, "deposit", deposit)]);
    },
    async fundMargin(deposit) {
      signAndSend(owner, [await sdk.changeMargin(MARKET, owner.publicKey, "deposit", deposit)], [], false);
    },
    async authorizeSession(delegate = Keypair.generate().publicKey) {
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
  fixture.diagnostics = [];
  await page.exposeBinding("signTerminalTestTransaction", async (_source, packet, address, mutate) => {
    fixture.signed++;
    if (fixture.fundOnSign) {
      const topUp = fixture.fundOnSign;
      fixture.fundOnSign = 0n;
      await fixture.fundMargin(topUp);
    }
    if (fixture.repriceOnSign) fixture.feeChanged = true;
    if (fixture.feeUnavailableOnSign) fixture.feeUnavailable = true;
    if (fixture.rentChangedOnSign) fixture.rentChanged = true;
    if (fixture.publishOnSign) {
      const updates = Number(fixture.publishOnSign);
      fixture.publishOnSign = false;
      for (let i = 0; i < updates; i++) await fixture.publish();
    }
    if (fixture.advanceOnSign) {
      fixture.advanceSlots(fixture.advanceOnSign);
      fixture.advanceOnSign = 0;
    }
    const tx = Transaction.from(Buffer.from(packet));
    const signer = address === fixture.owner.publicKey.toBase58() ? fixture.owner : fixture.other;
    assert.equal(tx.feePayer.toBase58(), signer.publicKey.toBase58());
    if (fixture.conditionalFee && !tx.instructions.some(ix => ix.programId.equals(ComputeBudgetProgram.programId))) {
      fixture.feeInjected++;
      tx.instructions.unshift(
        ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2000 }),
      );
    }
    if (mutate === true) tx.recentBlockhash = Keypair.generate().publicKey.toBase58();
    if (mutate === "data") {
      const instruction = tx.instructions.at(-1);
      instruction.data = Buffer.concat([instruction.data, Buffer.from([99])]);
    }
    if (mutate === "quote-limit") {
      const { data } = tx.instructions.at(-1);
      const limitOffset = data.length - 8;
      data.writeBigUInt64LE(data.readBigUInt64LE(limitOffset) ^ 1n, limitOffset);
    }
    if (mutate === "funding-amount") {
      const { data } = tx.instructions.at(-2);
      data.writeBigUInt64LE(data.readBigUInt64LE(8) - 1n, 8);
    }
    if (mutate === "budget-price" || mutate === "budget-with-guard") {
      tx.instructions[0] = ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 });
      tx.instructions[1] = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 90_000 });
    }
    if (["physical-price", "physical-guard", "over-cap-price"].includes(mutate)) {
      tx.instructions[1] = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: mutate === "over-cap-price" ? 100_001 : 100_000 });
    }
    if (typeof mutate === "string" && (mutate.startsWith("guard") || ["budget-with-guard", "physical-guard"].includes(mutate))) {
      const amount = Buffer.alloc(8);
      amount.writeBigUInt64LE(mutate === "guard-fail" ? 2n ** 64n - 1n : 1n);
      const assertion = Buffer.concat([Buffer.of(0), amount, Buffer.of(4)]);
      const thresholds = [1, 2, 3, 4].map(value => {
        const item = Buffer.from(assertion);
        item[1] = value;
        return item;
      });
      const data = mutate === "guard-unknown" ? Buffer.of(255) :
        mutate === "guard-multi" ? Buffer.concat([Buffer.of(6, 5, thresholds.length), ...thresholds]) :
          Buffer.concat([Buffer.of(5, 0), assertion]);
      tx.add(new TransactionInstruction({
        programId: new PublicKey(lighthouse),
        keys: [{ pubkey: signer.publicKey, isSigner: false, isWritable: false }],
        data,
      }));
    }
    tx.sign(signer);
    assert.ok(tx.verifySignatures());
    const wire = tx.serialize();
    fixture.walletWire = wire.toString("base64");
    if (fixture.failAfterSign) fixture.failOwnerRead = true;
    return [...wire];
  });
  await page.addInitScript(installStandardWallets, {
    owner: accountFixture(fixture.owner.publicKey), other: accountFixture(fixture.other.publicKey),
    names, local, binding: "signTerminalTestTransaction",
  });
  const { createGateway } = await import("../../apps/web/app/api/terminal/gateway.ts");
  const gateway = createGateway({
    call: async body => {
      await fixture.beforeRpc?.(body);
      const reply = fixture.handle({ id: 1, ...body });
      if (reply.error) throw Object.assign(new Error("fixture RPC error"), { code: reply.error.code });
      return reply;
    },
    connection: () => fixture.connection,
  });
  await page.route("**/api/terminal*", async route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.has("diagnostics")) {
      if (route.request().method() === "POST") fixture.diagnostics.push(route.request().postDataJSON());
      await route.fulfill({ status: 204 });
      return;
    }
    if (query.has("markets")) {
      const { DEFAULT_MINT } = await import("../../packages/sdk/market.ts");
      await route.fulfill({ json: { mints: [DEFAULT_MINT, ...(fixture.executionMints ?? [])] } });
      return;
    }
    const mint = query.has("mint") ? new PublicKey(query.get("mint")) : undefined;
    if (route.request().method() === "POST") {
      const request = route.request().postDataJSON();
      try {
        await route.fulfill({ json: { jsonrpc: "2.0", ...await gateway(request, undefined, mint) } });
      } catch (error) {
        await route.fulfill({ json: { jsonrpc: "2.0", id: request.id,
          error: { code: error.code ?? -32602, message: "Fixture gateway rejected the request." } } });
      }
      return;
    }
    const owner = query.get("owner");
    if (owner) await fixture.beforeRpc?.({ method: "getAccountInfo", params: [owner] });
    if (owner && (fixture.failOwnerRead || fixture.failNextOwnerSnapshots > 0)) {
      if (fixture.failNextOwnerSnapshots > 0) fixture.failNextOwnerSnapshots--;
      await route.fulfill({ status: 503, json: { error: "Fixture snapshot unavailable." } });
      return;
    }
    await route.fulfill({ body: await fixture.snapshot(owner, Number(query.get("minContextSlot") ?? 0), mint), contentType: "application/json" });
  });
}

module.exports = { createTerminalFixture, attachTerminal };
