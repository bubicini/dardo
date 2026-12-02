const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const { EventParser, Program } = require("@coral-xyz/anchor");
const {
  Connection, Keypair, PublicKey, SYSVAR_CLOCK_PUBKEY, sendAndConfirmTransaction, SystemProgram, Transaction,
} = require("@solana/web3.js");
const { checkLiveOracle } = require("../support/oracle.cjs");
const { runVertical } = require("../support/vertical.cjs");
const idl = require("../../target/idl/adaptive_perps.json");

const rpc = "http://127.0.0.1:3899";
const loader = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const solQuote = new PublicKey("So11111111111111111111111111111111111111112");

test("Agave validates configuration and executes the native SOL trading vertical", async () => {
  const connection = new Connection(rpc, "confirmed");
  const program = new Program(idl, { connection });
  const upgradeAuthority = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(process.env.LOCAL_VALIDATOR_KEYPAIR, "utf8"))),
  );
  const admin = Keypair.generate();
  const risk = Keypair.generate();
  const proposer = Keypair.generate();
  const send = (signer, instruction, extra = []) => sendAndConfirmTransaction(
    connection, new Transaction().add(...[instruction].flat()), [signer, ...extra],
    { commitment: "confirmed" },
  );

  await send(upgradeAuthority, SystemProgram.transfer({
    fromPubkey: upgradeAuthority.publicKey, toPubkey: proposer.publicKey, lamports: 100_000_000,
  }));

  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
  const [programData] = PublicKey.findProgramAddressSync([program.programId.toBuffer()], loader);
  const initialize = (signer, adminKey = admin.publicKey) => program.methods
    .initializeConfig(adminKey, risk.publicKey, 100)
    .accountsStrict({
      config, upgradeAuthority: signer.publicKey, program: program.programId, programData,
      systemProgram: SystemProgram.programId,
    }).instruction();
  await assert.rejects(send(proposer, await initialize(proposer)), /WrongUpgradeAuthority/);
  assert.equal(await connection.getAccountInfo(config), null);
  await assert.rejects(send(upgradeAuthority, await initialize(upgradeAuthority, risk.publicKey)), /InvalidAuthorities/);
  assert.equal(await connection.getAccountInfo(config), null);
  await send(upgradeAuthority, await initialize(upgradeAuthority));

  const configured = await program.account.globalConfig.fetch(config);
  assert.ok(configured.admin.equals(admin.publicKey));
  assert.ok(configured.riskAuthority.equals(risk.publicKey));
  assert.equal(configured.maxLeverage, 100);

  function proposal(mint, version, signer) {
    const versionSeed = Buffer.alloc(2);
    versionSeed.writeUInt16LE(version);
    const [market] = PublicKey.findProgramAddressSync(
      [Buffer.from("market"), mint.toBuffer(), solQuote.toBuffer(), versionSeed],
      program.programId,
    );
    const instruction = program.methods.proposeMarket(mint, version).accountsStrict({
      config, market, proposer: signer.publicKey, systemProgram: SystemProgram.programId,
    }).instruction();
    return { market, instruction };
  }

  const baseMint = Keypair.generate().publicKey;
  const invalid = proposal(baseMint, 2, proposer);
  await assert.rejects(send(proposer, await invalid.instruction), /InvalidMarketIdentity/);
  assert.equal(await connection.getAccountInfo(invalid.market), null);

  const valid = proposal(baseMint, 1, proposer);
  const signature = await send(proposer, await valid.instruction);
  const proposed = await program.account.market.fetch(valid.market);
  assert.ok(proposed.config.equals(config));
  assert.ok(proposed.baseMint.equals(baseMint));
  assert.ok(proposed.proposer.equals(proposer.publicKey));
  assert.equal(proposed.version, 1);
  const tx = await connection.getTransaction(signature, { commitment: "confirmed" });
  assert.ok(new EventParser(program.programId, program.coder)
    .parseLogs(tx.meta.logMessages).next().value.data.market.equals(valid.market));

  const duplicate = proposal(baseMint, 1, upgradeAuthority);
  await assert.rejects(send(upgradeAuthority, await duplicate.instruction), /already in use|already initialized/i);
  assert.ok((await program.account.market.fetch(valid.market)).proposer.equals(proposer.publicKey));

  const harness = {
    program, config, admin, risk,
    view: process.env.DARDO_VERIFY_UI === "1" ? async (_book, market, owner) => {
      const url = new URL("http://127.0.0.1:3101");
      url.searchParams.set("market", market.toBase58());
      url.searchParams.set("owner", owner.toBase58());
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.match(html, /Localnet · TEST FIXTURE/);
      assert.match(html, /Confirmed at slot/);
      assert.match(html, /<dt>Reserved maximum profit<\/dt><dd>8 SOL<\/dd>/);
      assert.match(html, /<dt>Available margin<\/dt><dd>7.988 SOL<\/dd>/);
      assert.match(html, /<dt>Locked margin<\/dt><dd>2 SOL<\/dd>/);
      assert.match(html, /LP deposits and withdrawals are locked/);
    } : undefined,
    send: async (signer, instruction, extra = []) => {
      const signature = await send(signer, instruction, extra);
      const result = await connection.getTransaction(signature, { commitment: "confirmed" });
      return { logs: result.meta.logMessages };
    },
    reject: (signer, instructions, pattern, extra = []) => assert.rejects(send(signer, instructions, extra), pattern),
    read: (key) => connection.getAccountInfo(key),
    readMany: (keys) => connection.getMultipleAccountsInfo(keys, "confirmed"),
    rent: (size) => connection.getMinimumBalanceForRentExemption(size),
    fund: (signer, amount) => send(upgradeAuthority, SystemProgram.transfer({
      fromPubkey: upgradeAuthority.publicKey, toPubkey: signer.publicKey, lamports: amount,
    })),
    time: async () => (await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY)).data.readBigInt64LE(32),
    currentSlot: async () => BigInt(await connection.getSlot()),
    advanceSlot: async (slot) => {
      const timeout = Date.now() + 15_000;
      while (BigInt(await connection.getSlot()) < slot) {
        assert.ok(Date.now() < timeout, "Validator did not advance slots");
        await new Promise(resolve => setTimeout(resolve, 150));
      }
    },
  };
  await runVertical(harness);
  await checkLiveOracle(harness);
});
