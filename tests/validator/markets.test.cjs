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
    view: process.env.DARDO_VERIFY_UI === "1" ? async (_book, market, owner, view, signer) => {
      const url = new URL("http://127.0.0.1:3101");
      url.searchParams.set("market", market.toBase58());
      url.searchParams.set("owner", owner.toBase58());
      if (view === "revoke") {
        const walletName = process.env.DARDO_TEST_WALLET ?? "Phantom";
        assert.ok(["Phantom", "Solflare"].includes(walletName), "Expected Phantom or Solflare");
        const { chromium } = require("@playwright/test");
        const browser = await chromium.launch({
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
        });
        try {
          const page = await browser.newPage();
          const errors = [];
          page.on("pageerror", error => errors.push(error.message));
          page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
          // The injected wallet is a test adapter. The real ephemeral owner
          // signature is made by Node and no private key enters the page.
          await page.exposeFunction("signLocalOwner", (bytes) => {
            const transaction = Transaction.from(Uint8Array.from(bytes));
            transaction.partialSign(signer);
            return Array.from(transaction.serialize());
          });
          const { installStandardWallets, accountFixture } = require("../support/standard-wallet.cjs");
          await page.addInitScript(installStandardWallets, {
            owner: accountFixture(owner), names: [walletName], local: true, binding: "signLocalOwner",
          });
          await page.goto(url.href);
          await page.getByText("Expired", { exact: true }).waitFor();
          try {
            await page.getByRole("button", { name: "Connect wallet" }).click();
            await page.getByRole("dialog").getByRole("button", { name: walletName, exact: true }).click();
            await page.getByRole("button", { name: "Revoke session" }).click({ timeout: 12_000 });
            await page.getByRole("button", { name: `Sign with ${walletName}` }).click({ timeout: 12_000 });
            await page.getByText("Revoked", { exact: true }).waitFor({ timeout: 12_000 });
          } catch (error) {
            throw new Error(`Revocation UI did not confirm: ${await page.locator("[role=status]").allTextContents()} / ${errors.join(" | ")}`, { cause: error });
          }
          return;
        } finally {
          await browser.close();
        }
      }
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      assert.equal(response.status, 200);
      const head = response.headers.get("content-security-policy");
      assert.match(head, /script-src 'self' 'nonce-[0-9a-f]{32}'/);
      const html = await response.text();
      assert.match(html, /Localnet · TEST FIXTURE/);
      assert.match(html, /Confirmed at slot/);
      if (view === "session") {
        assert.match(html, /Session permissions/);
        assert.match(html, /Authorized/);
        assert.match(html, /Revoke session/);
        return;
      }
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
