import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { classify, reconcilePrior, uploadBudget } from "../../services/deploy/preflight.mjs";
import { awaitBatch } from "../../services/deploy/upload-confirm.mjs";
import { LOADER, planChunks, signedWrite, writeChunkSize, writeTransaction } from "../../services/deploy/upload-plan.mjs";
import { uploadBuffer } from "../../services/deploy/upload.mjs";
import { rotationState, replaceBuffer, verifyLegacyBuffer } from "../../services/deploy/sbpfv3-buffer.mjs";
import { deploymentFeatures } from "../../services/deploy/sbpfv3-features.mjs";
import { unsignedFinalization } from "../../services/deploy/finalization-message.mjs";
import { candidateOperations } from "../../services/deploy/sbpfv3-operations.mjs";
import { APPROVED } from "../../services/deploy/manifest.mjs";
import { verifyCandidate } from "../../services/deploy/sbpfv3-candidate.mjs";
import { pause } from "../../services/live/runtime.mjs";

test("Agave rejects legacy deployment and atomically rotates, resumes and deploys SBPFv3", { timeout: 420_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "dardo-recovery-test-"));
  try {
    const connection = new Connection("http://127.0.0.1:3899", "confirmed");
    const binary = await readFile("target/deploy/adaptive_perps.so");
    const idl = await readFile("packages/idl/adaptive_perps.json");
    verifyCandidate(binary, idl);
    await deploymentFeatures(connection);
    const fundingKey = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(await readFile(process.env.LOCAL_VALIDATOR_KEYPAIR))));
    const payer = Keypair.generate();
    const authority = fundingKey;
    const oldBuffer = new PublicKey(process.env.LOCAL_LEGACY_BUFFER);
    const buffer = Keypair.generate();
    const program = Keypair.generate();
    const bufferLength = 37 + binary.length;
    const lamports = await connection.getMinimumBalanceForRentExemption(binary.length + 45);
    const shortSleep = ms => ms === 1250 ? Promise.resolve() : pause(90);
    const poll = (signatures, block) => awaitBatch({ readStatuses: async () => (await connection.getSignatureStatuses(signatures)).value,
      readHeight: () => connection.getBlockHeight("finalized"), count: signatures.length,
      lastValidBlockHeight: block.lastValidBlockHeight, sleep: shortSleep });
    const fundingBlock = await connection.getLatestBlockhash();
    const funding = new Transaction({ feePayer: fundingKey.publicKey, recentBlockhash: fundingBlock.blockhash })
      .add(SystemProgram.transfer({ fromPubkey: fundingKey.publicKey, toPubkey: payer.publicKey, lamports: lamports + 1_000_000_000 }));
    funding.sign(fundingKey);
    await poll([await connection.sendRawTransaction(funding.serialize())], fundingBlock);
    const prepare = async () => {
      const block = await connection.getLatestBlockhash();
      return { block, context: { payer: payer.publicKey, authority: authority.publicKey, buffer: buffer.publicKey, blockhash: block.blockhash } };
    };
    const { context } = await prepare();
    const chunkSize = writeChunkSize(context);
    assert.equal(chunkSize, 840);
    const oldInfo = await connection.getAccountInfo(oldBuffer);
    const legacy = verifyLegacyBuffer(oldInfo, authority.publicKey);
    const simulateDeploy = async (buffer, bytes) => {
      const { blockhash } = await connection.getLatestBlockhash();
      const rent = await connection.getMinimumBalanceForRentExemption(36);
      const tx = unsignedFinalization({ payer: payer.publicKey, program: program.publicKey, buffer,
        authority: authority.publicKey, bytes, rent, blockhash });
      assert.ok(tx.signatures.every(signature => signature.every(byte => byte === 0)));
      return (await connection.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true })).value;
    };
    const legacySimulation = await simulateDeploy(oldBuffer, legacy.length);
    assert.deepEqual(legacySimulation.err, { InstructionError: [2, "InvalidAccountData"] });
    assert.ok(legacySimulation.logs.some(log => log.includes("Detected sbpf_version required by the executable which are not enabled")));

    const verifyRotation = async () => {
      const [oldInfo, newInfo] = await connection.getMultipleAccountsInfo([oldBuffer, buffer.publicKey]);
      return rotationState({ oldInfo, newInfo, authority: authority.publicKey, binary, chunkSize, candidateRent: lamports });
    };
    assert.equal(await verifyRotation(), "ready");
    const rotation = async (candidateRent, signer = authority) => {
      const block = await connection.getLatestBlockhash();
      const tx = new Transaction({ feePayer: payer.publicKey, recentBlockhash: block.blockhash }).add(...replaceBuffer({
        oldBuffer, newBuffer: buffer.publicKey, payer: payer.publicKey, authority: signer.publicKey,
        bytes: binary.length, candidateRent,
      }));
      tx.sign(payer, signer, buffer);
      return { block, tx };
    };
    const wrongRotation = await rotation(lamports, Keypair.generate());
    await assert.rejects(connection.sendRawTransaction(wrongRotation.tx.serialize()), /Incorrect authority/);
    const impossible = await rotation(lamports + 20_000_000_000);
    const rejectedRotation = await connection.sendRawTransaction(impossible.tx.serialize(), { skipPreflight: true });
    assert.ok((await connection.confirmTransaction({ ...impossible.block, signature: rejectedRotation }, "confirmed")).value.err);
    assert.equal(await verifyRotation(), "ready");
    assert.deepEqual(await connection.getAccountInfo(oldBuffer), oldInfo);
    const paths = {};
    for (const [name, key] of Object.entries({ program, payer, upgrade: authority, buffer })) {
      paths[name] = join(dir, name + ".json");
      await writeFile(paths[name], JSON.stringify(Array.from(key.secretKey)), { mode: 0o600 });
    }
    const genesis = await connection.getGenesisHash();
    const keys = { ...Object.fromEntries(Object.keys(APPROVED).map(role => [role, Keypair.generate().publicKey])),
      deployer: payer.publicKey, upgrade: authority.publicKey };
    const roles = { deployer: { key: payer, path: paths.payer }, upgrade: { key: authority, path: paths.upgrade } };
    let persisted = null;
    let creations = 0;
    const loadReplacement = async create => {
      if (create) {
        assert.equal(persisted, null);
        creations++;
        persisted = { key: buffer, path: paths.buffer };
      }
      return persisted;
    };
    const configured = { binary, idl, program: program.publicKey, oldBuffer, roleKeys: keys, roles,
      loadReplacement, withProgramKey: async run => run(paths.program), sleep: shortSleep };
    const proxy = overrides => new Proxy(connection, { get(target, name) {
      const value = overrides[name] ?? target[name];
      return typeof value === "function" ? value.bind(target) : value;
    } });
    const setup = (transport = connection, opts = {}) => candidateOperations({ ...configured, ...opts,
      rpc: { connection: transport, genesis, socket: "ws://127.0.0.1:3900" } });
    const ready = await setup();
    await assert.rejects(ready.smokeContext(), /Verify candidate deployment/);
    await assert.rejects(ready.resume(), /Authorize atomic replacement/);
    const aliased = await setup(connection, { loadReplacement: async () => ({ key: program }) });
    await assert.rejects(aliased.status(), /Replacement aliases a reserved identity/);
    const wrongSigner = await setup(connection, { roles: { ...roles, deployer: { key: Keypair.generate() } } });
    await assert.rejects(wrongSigner.rotate(), /signer identity mismatch/);
    const emptyPayer = Keypair.generate();
    const testBarrier = {
      getBlockHeight: async () => (await connection.getLatestBlockhash()).lastValidBlockHeight + 1,
    };
    // Lower the available balance from a real RPC snapshot to cover the explicit
    // budget guard independently of the legacy buffer refund amount.
    const insufficient = await setup(proxy({ ...testBarrier,
      async getMultipleAccountsInfoAndContext(addresses, config) {
        const snapshot = await connection.getMultipleAccountsInfoAndContext(addresses, config);
        const index = addresses.findIndex(key => key.equals(emptyPayer.publicKey));
        if (index !== -1) snapshot.value[index] = null;
        return snapshot;
      },
      sendRawTransaction: () => assert.fail("Insufficient budget must not send"),
    }), { roleKeys: { ...keys, deployer: emptyPayer.publicKey },
      roles: { ...roles, deployer: { key: emptyPayer } } });
    await assert.rejects(insufficient.rotate(), /Insufficient payer balance/);
    const invalidSimulation = await setup(proxy({ ...testBarrier,
      async simulateTransaction(tx, options) {
        assert.ok(tx.signatures.every(sig => sig.every(byte => byte === 0)));
        assert.equal(options.sigVerify, false);
        return { value: { err: { InstructionError: [0, "InvalidAccountData"] } } };
      },
      sendRawTransaction: () => assert.fail("Failed simulation must not send"),
    }));
    await assert.rejects(invalidSimulation.rotate(), /Atomic replacement simulation rejected/);
    assert.equal(await verifyRotation(), "ready");
    assert.equal(creations, 1);
    const payerBeforeRotation = await connection.getBalance(payer.publicKey);
    const receipt = await (await setup()).rotate();
    assert.equal(receipt.phase, "rotated");
    assert.equal(receipt.refunded, oldInfo.lamports);
    assert.equal(receipt.fee, 15_000);
    assert.equal(receipt.payerAfter, payerBeforeRotation + oldInfo.lamports - lamports - receipt.fee);
    assert.equal(await connection.getBalance(payer.publicKey), receipt.payerAfter);
    assert.equal(await verifyRotation(), "rotated");
    assert.equal(await connection.getAccountInfo(oldBuffer), null);
    const restarted = await (await setup(proxy({ sendRawTransaction: () => assert.fail("Rotation replay must not send") }))).rotate();
    assert.equal(restarted.already, true);
    assert.equal(restarted.signature, receipt.signature);
    assert.equal(creations, 1);
    const readBuffer = async config => {
      const info = await connection.getAccountInfo(buffer.publicKey, config);
      assert.ok(info.owner.equals(LOADER));
      assert.equal(info.lamports, lamports);
      assert.equal(info.data.length, bufferLength);
      assert.equal(info.data.readUInt32LE(0), 1);
      assert.ok(new PublicKey(info.data.subarray(5, 37)).equals(authority.publicKey));
      return info.data.subarray(37);
    };
    const { context: seedContext, block } = await prepare();
    const seed = [];
    for (const offset of [0, 900, 3600]) {
      const tx = writeTransaction(seedContext, offset, binary.subarray(offset, offset + 900), false);
      tx.sign(payer, authority);
      const bytes = tx.serialize();
      assert.equal(bytes.length, 1216);
      seed.push(await connection.sendRawTransaction(bytes));
    }
    const initial = await readBuffer(await poll(seed, block));
    assert.deepEqual(initial.subarray(0, 1800), binary.subarray(0, 1800));
    assert.deepEqual(initial.subarray(3600, 4500), binary.subarray(3600, 4500));
    const firstPlan = planChunks(binary, initial, chunkSize);
    assert.ok(firstPlan.pending.length > 700);
    assert.ok(firstPlan.pending.some(row => row.offset + row.bytes.length === binary.length));
    assert.ok(!firstPlan.pending.some(row => row.offset === 0 || row.offset === 840));

    const wrong = Keypair.generate();
    const rejected = await prepare();
    const rejectedTx = writeTransaction({ ...rejected.context, authority: wrong.publicKey }, 1800, binary.subarray(1800, 1816));
    const bad = await connection.sendRawTransaction(signedWrite(rejectedTx, payer, wrong), { skipPreflight: true });
    await assert.rejects(poll([bad], rejected.block), /write rejected/);
    assert.deepEqual((await readBuffer("confirmed")).subarray(1800, 1816), Buffer.alloc(16));

    const settings = { binary, chunkSize, payer, authority, buffer: buffer.publicKey, readBuffer,
      sleep: shortSleep, report: () => {} };
    let interruptedSignature;
    const interrupted = {
      getLatestBlockhash: (...args) => connection.getLatestBlockhash(...args),
      async sendRawTransaction(bytes, options) {
        interruptedSignature = await connection.sendRawTransaction(bytes, options);
        throw new Error("simulated transport disconnect after Agave accepted the packet");
      },
    };
    await assert.rejects(uploadBuffer({ ...settings, connection: interrupted, initialBytes: initial }), /write RPC stopped: transport error/);
    assert.ok(interruptedSignature);
    await reconcilePrior(connection, shortSleep);
    const reconciled = await readBuffer("finalized");
    assert.ok(planChunks(binary, reconciled, chunkSize).pending.length < firstPlan.pending.length);

    // Deliver one real signed packet late, and hold a second past real Agave
    // expiry to require a fresh blockhash only for that still-missing range.
    const missing = planChunks(binary, reconciled, chunkSize).pending;
    const deferred = [];
    let accepted = 0;
    let expired = false;
    let late = false;
    let originalBlock, latestWriteBlock;
    const injected = {
      async getLatestBlockhash(...args) {
        const block = await connection.getLatestBlockhash(...args);
        // Only remember the hash used to sign the first outgoing write;
        // readiness and fee quotes also request blockhashes.
        latestWriteBlock = block;
        return block;
      },
      getBlockHeight: (...args) => connection.getBlockHeight(...args),
      async getSignatureStatuses(signatures) {
        if (!late && deferred.length === 2) {
          late = true;
          const statuses = await connection.getSignatureStatuses(signatures);
          assert.equal(statuses.value[0], null);
          await connection.sendRawTransaction(deferred[0]);
          return statuses;
        }
        return connection.getSignatureStatuses(signatures);
      },
      async sendRawTransaction(bytes, options) {
        assert.ok(bytes.length <= 1200);
        const tx = Transaction.from(bytes);
        assert.ok(tx.verifySignatures());
        if (++accepted <= 2) {
          originalBlock ??= latestWriteBlock;
          deferred.push(bytes);
          return anchor.utils.bytes.bs58.encode(tx.signature);
        }
        if (!expired && deferred.length === 2 && tx.instructions[1].data.readUInt32LE(4) === missing[1].offset) {
          expired = true;
          assert.ok(await connection.getBlockHeight("finalized") > originalBlock.lastValidBlockHeight);
          assert.notEqual(tx.recentBlockhash, originalBlock.blockhash);
          await assert.rejects(connection.sendRawTransaction(deferred[1]), /Blockhash not found/i);
        }
        return connection.sendRawTransaction(bytes, options);
      },
    };
    const feeTx = writeTransaction((await prepare()).context, 0, Buffer.alloc(chunkSize));
    const fee = (await connection.getFeeForMessage(feeTx.compileMessage())).value;
    assert.ok(fee >= 10_000 && fee < 11_000);
    const budget = uploadBudget(missing.length, fee);
    assert.equal(budget.uploadFeeEstimate, missing.length * fee);
    assert.ok(budget.feeReserve >= budget.uploadFeeEstimate * 3);
    const balanceBefore = await connection.getBalance(payer.publicKey);
    // The recovery entry point starts with a real expiry barrier and invokes
    // the existing upload loop using this fault-injected RPC transport.
    const rejectedFinalization = await setup(proxy({ ...injected,
      async simulateTransaction(tx, options) {
        assert.ok(tx.signatures.every(sig => sig.every(byte => byte === 0)));
        assert.equal(options.sigVerify, false);
        const verified = await connection.simulateTransaction(tx, options);
        assert.equal(verified.value.err, null);
        return { value: { err: { InstructionError: [2, "InvalidAccountData"] } } };
      },
    }));
    await assert.rejects(rejectedFinalization.resume(), /Candidate finalization simulation rejected/);
    assert.equal(await connection.getAccountInfo(program.publicKey), null);
    const spent = balanceBefore - await connection.getBalance(payer.publicKey);
    assert.equal(spent, budget.uploadFeeEstimate);
    assert.ok(spent < budget.feeReserve);
    assert.ok(late && expired);
    assert.deepEqual(await readBuffer("confirmed"), binary);
    const candidateSimulation = await simulateDeploy(buffer.publicKey, binary.length);
    assert.equal(candidateSimulation.err, null, candidateSimulation.logs?.join("\n"));
    const deployment = await (await setup()).resume();
    assert.ok(deployment.signature && deployment.slot > 0);
    const afterRestart = await setup(proxy({ sendRawTransaction: () => assert.fail("Deployed restart must not send") }));
    assert.equal((await afterRestart.resume()).signature, deployment.signature);
    assert.equal((await afterRestart.smokeContext()).deployment, "matching");
    await assert.rejects(readFile(join(dir, "rpc.json")), { code: "ENOENT" });
    const pda = PublicKey.findProgramAddressSync([program.publicKey.toBuffer()], LOADER)[0];
    const [deployed, data, closedBuffer] = await connection.getMultipleAccountsInfo([program.publicKey, pda, buffer.publicKey]);
    assert.equal(classify(deployed, data, binary, pda, authority.publicKey.toBase58()), "matching");
    assert.equal(closedBuffer, null);
    console.log(`Recovered ${missing.length} ranges; write fees ${spent} lamports; CLI receipt verified at local slot ${deployment.slot}; simulations legacy=${legacySimulation.unitsConsumed} CU and candidate=${candidateSimulation.unitsConsumed} CU.`);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
