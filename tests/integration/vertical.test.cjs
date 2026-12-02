const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Program } = require("@coral-xyz/anchor");
const { Keypair, PublicKey, Transaction } = require("@solana/web3.js");
const { LiteSVM, TransactionMetadata, FailedTransactionMetadata } = require("litesvm");
const { checkLiveOracle } = require("../support/oracle.cjs");
const { runVertical } = require("../support/vertical.cjs");
const idl = require("../../target/idl/adaptive_perps.json");

for (const kind of ["fixture", "default", "oracle"]) {
  const fixtures = kind === "fixture";
  const label = { fixture: "LiteSVM executes the native SOL trading vertical",
    default: "Default SBF rejects fixture market initialization",
    oracle: "Default SBF enforces authenticated oracle states and projections" };
  test(label[kind], async (t) => {
    const svm = new LiteSVM();
    svm.warpToSlot(1n);
    const program = new Program(idl, {});
    const artifact = fixtures ? "target/fixtures/adaptive_perps.so" : "target/deploy/adaptive_perps.so";
    svm.addProgramFromFile(program.programId, artifact);
    const admin = Keypair.generate();
    const risk = Keypair.generate();
    const [config, bump] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
    // LiteSVM loads SBF via the legacy loader. The Agave suite tests the real upgrade-authority initializer.
    const data = await program.coder.accounts.encode("globalConfig", {
      admin: admin.publicKey, riskAuthority: risk.publicKey, maxLeverage: 100, bump,
    });
    svm.setAccount(config, {
      lamports: Number(svm.minimumBalanceForRentExemption(BigInt(data.length))),
      data, owner: program.programId, executable: false, rentEpoch: 0,
    });
    let maxUnits = 0n;
    function transact(signer, instructions, extra = []) {
      svm.expireBlockhash();
      const tx = new Transaction({
        feePayer: signer.publicKey, recentBlockhash: svm.latestBlockhash(),
      }).add(...instructions);
      tx.sign(signer, ...extra);
      return svm.sendTransaction(tx);
    }

    const harness = {
      program, config, admin, risk, fixtureDisabled: !fixtures,
      send: (signer, instruction, extra = []) => {
        const result = transact(signer, [instruction], extra);
        assert.ok(result instanceof TransactionMetadata, result.meta?.().logs().join("\n"));
        if (result.computeUnitsConsumed() > maxUnits) maxUnits = result.computeUnitsConsumed();
        return { logs: result.logs() };
      },
      reject: (signer, instructions, pattern, extra = []) => {
        const result = transact(signer, [instructions].flat(), extra);
        assert.ok(result instanceof FailedTransactionMetadata);
        assert.match(result.meta().logs().join("\n"), pattern);
      },
      read: (key) => svm.getAccount(key),
      readMany: async (keys) => keys.map((key) => {
        const account = svm.getAccount(key);
        return account && { ...account, data: Buffer.from(account.data) };
      }),
      fund: (signer, amount) => assert.ok(svm.airdrop(signer.publicKey, amount) instanceof TransactionMetadata),
      rent: (bytes) => svm.minimumBalanceForRentExemption(BigInt(bytes)),
      setStale: () => {
        const clock = svm.getClock();
        clock.unixTimestamp += 16n;
        svm.setClock(clock);
      },
      time: () => svm.getClock().unixTimestamp,
      setClock: (timestamp) => {
        const clock = svm.getClock();
        clock.unixTimestamp = timestamp;
        svm.setClock(clock);
      },
      currentSlot: () => svm.getClock().slot,
      advanceSlot: (slot) => svm.warpToSlot(slot),
    };
    if (kind === "oracle") {
      await harness.fund(admin, 100_000_000_000n);
      await checkLiveOracle(harness);
    } else {
      await runVertical(harness);
    }
    t.diagnostic(`Maximum CU in successful fixture instructions: ${maxUnits}`);
  });
}
