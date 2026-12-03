const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { gunzipSync } = require("node:zlib");
const { test } = require("node:test");
const { Keypair, PublicKey, Transaction } = require("@solana/web3.js");
const { FailedTransactionMetadata, TransactionMetadata } = require("litesvm");
const { bytes } = require("@coral-xyz/anchor").utils;
const { createSvm } = require("../support/litesvm.cjs");

test("SBPF loader rejects the legacy ELF and atomically refunds, replaces and deploys v3", async t => {
  const { LOADER, planChunks, writeChunkSize, writeTransaction } = await import("../../services/deploy/upload-plan.mjs");
  const { replaceBuffer, rotationState, verifyLegacyBuffer } = await import("../../services/deploy/sbpfv3-buffer.mjs");
  const { verifyCandidate } = await import("../../services/deploy/sbpfv3-candidate.mjs");
  const { unsignedFinalization } = await import("../../services/deploy/finalization-message.mjs");
  const { classify } = await import("../../services/deploy/preflight.mjs");
  const { uploadBuffer } = await import("../../services/deploy/upload.mjs");
  const binary = readFileSync("target/deploy/adaptive_perps.so");
  verifyCandidate(binary, readFileSync("packages/idl/adaptive_perps.json"));
  const legacy = gunzipSync(readFileSync("tests/fixtures/gate4c-legacy.elf.gz"));
  const local = createSvm();
  const payer = Keypair.generate();
  const authority = Keypair.generate();
  const replacement = Keypair.generate();
  const program = Keypair.generate();
  const oldBuffer = Keypair.generate().publicKey;
  const rent = bytes => Number(local.minimumBalanceForRentExemption(BigInt(bytes)));
  const funding = 1_110_399_525;
  const refund = rent(legacy.length + 45);
  assert.ok(local.airdrop(payer.publicKey, BigInt(funding)) instanceof TransactionMetadata);
  const header = Buffer.alloc(37);
  header.writeUInt32LE(1);
  header[4] = 1;
  authority.publicKey.toBuffer().copy(header, 5);
  local.setAccount(oldBuffer, { owner: LOADER, executable: false, lamports: refund,
    data: Buffer.concat([header, legacy]) });
  const send = (instructions, signers) => {
    local.expireBlockhash();
    const tx = new Transaction({ feePayer: payer.publicKey, recentBlockhash: local.latestBlockhash() }).add(...instructions);
    tx.sign(payer, ...signers);
    return local.sendTransaction(tx);
  };
  const deployTx = (buffer, size) => {
    local.expireBlockhash();
    const tx = unsignedFinalization({ payer: payer.publicKey, program: program.publicKey, buffer,
      authority: authority.publicKey, bytes: size, rent: rent(36), blockhash: local.latestBlockhash() });
    const signed = Transaction.from(tx.serialize());
    signed.sign(payer, program, authority);
    return signed;
  };
  const oldAttempt = local.simulateTransaction(deployTx(oldBuffer, legacy.length));
  assert.ok(oldAttempt instanceof FailedTransactionMetadata);
  assert.match(oldAttempt.meta().logs().join("\n"), /Detected sbpf_version required by the executable which are not enabled/);
  assert.equal(local.getAccount(program.publicKey), null);

  const context = { payer: payer.publicKey, authority: authority.publicKey, buffer: replacement.publicKey,
    blockhash: local.latestBlockhash() };
  const chunkSize = writeChunkSize(context);
  const candidateRent = rent(binary.length + 45);
  const readState = () => rotationState({ oldInfo: local.getAccount(oldBuffer), newInfo: local.getAccount(replacement.publicKey),
    authority: authority.publicKey, binary, chunkSize, candidateRent });
  const instructions = (candidateRent, signer = authority) => replaceBuffer({
    oldBuffer, newBuffer: replacement.publicKey, payer: payer.publicKey, authority: signer.publicKey,
    bytes: binary.length, candidateRent,
  });
  assert.equal(readState(), "ready");
  const wrong = Keypair.generate();
  const wrongAuthority = send(instructions(candidateRent, wrong), [wrong, replacement]);
  assert.ok(wrongAuthority instanceof FailedTransactionMetadata);
  assert.match(wrongAuthority.meta().logs().join("\n"), /Incorrect authority/);
  const rejected = send(instructions(candidateRent + 10_000_000_000), [authority, replacement]);
  assert.ok(rejected instanceof FailedTransactionMetadata);
  assert.equal(readState(), "ready");
  assert.deepEqual(verifyLegacyBuffer(local.getAccount(oldBuffer), authority.publicKey), legacy);
  assert.equal(local.getAccount(oldBuffer).lamports, refund);
  const before = local.getAccount(payer.publicKey).lamports;
  const rotated = send(instructions(candidateRent), [authority, replacement]);
  assert.ok(rotated instanceof TransactionMetadata, rotated.meta?.().logs().join("\n"));
  assert.equal(local.getAccount(payer.publicKey).lamports, before + refund - candidateRent - 15_000);
  assert.equal(readState(), "rotated");

  // Seed confirmed legacy-offset ranges into the NEW buffer. Existing recovery
  // then reconciles against the new hash and uploads the remaining signed ranges.
  const oldRange = writeTransaction({ ...context, blockhash: local.latestBlockhash() }, 0, binary.subarray(0, 900), false);
  oldRange.sign(payer, authority);
  assert.ok(local.sendTransaction(oldRange) instanceof TransactionMetadata);
  const readBuffer = async () => local.getAccount(replacement.publicKey).data.subarray(37);
  const settings = { binary, chunkSize, payer, authority, buffer: replacement.publicKey,
    readBuffer, sleep: async () => {}, report: () => {} };
  const initial = await readBuffer();
  const originalPlan = planChunks(binary, initial, chunkSize);
  assert.ok(!originalPlan.pending.some(range => range.offset === 0));
  const statuses = new Map();
  const sendPacket = wire => {
    assert.ok(wire.length <= 1200);
    const tx = Transaction.from(wire);
    const result = local.sendTransaction(tx);
    assert.ok(result instanceof TransactionMetadata, result.meta?.().logs().join("\n"));
    const signature = bytes.bs58.encode(tx.signature);
    statuses.set(signature, { err: null, slot: 1, confirmationStatus: "confirmed" });
    return signature;
  };
  const getLatestBlockhash = async () => {
    local.expireBlockhash();
    return { blockhash: local.latestBlockhash(), lastValidBlockHeight: 150 };
  };
  await assert.rejects(uploadBuffer({ ...settings, initialBytes: initial, connection: {
    getLatestBlockhash,
    async sendRawTransaction(wire) {
      sendPacket(wire);
      throw new Error("transport lost after real VM write");
    },
  } }), /transport error/);
  const initialBytes = await readBuffer();
  const planned = planChunks(binary, initialBytes, chunkSize);
  assert.equal(planned.pending.length, originalPlan.pending.length - 1);

  const deferred = [];
  let submitted = 0;
  let late = false;
  let expired = false;
  let retried = false;
  const takesExpiry = planned.pending[1].offset;
  const connection = {
    getLatestBlockhash,
    async sendRawTransaction(wire) {
      const tx = Transaction.from(wire);
      if (++submitted <= 2) {
        deferred.push(wire);
        return bytes.bs58.encode(tx.signature);
      }
      if (tx.instructions[1].data.readUInt32LE(4) === takesExpiry) {
        assert.ok(expired);
        assert.notEqual(tx.recentBlockhash, Transaction.from(deferred[1]).recentBlockhash);
        const result = local.sendTransaction(Transaction.from(deferred[1]));
        assert.ok(result instanceof FailedTransactionMetadata);
        assert.equal(result.err(), 7); // LiteSVM 1.6.3 BlockhashNotFound enum.
        retried = true;
      }
      return sendPacket(wire);
    },
    async getSignatureStatuses(signatures) {
      const value = signatures.map(signature => statuses.get(signature));
      if (!late) {
        assert.equal(value[0], undefined);
        sendPacket(deferred[0]);
        late = true;
      }
      return { value };
    },
    async getBlockHeight() {
      if (!expired) {
        // Stand-in for finalized progress; LiteSVM rejects the retired packet.
        local.expireBlockhash();
        expired = true;
      }
      return 151;
    },
  };
  await uploadBuffer({ ...settings, connection, initialBytes });
  assert.ok(late && expired && retried);
  assert.deepEqual(await readBuffer(), binary);

  const deploy = deployTx(replacement.publicKey, binary.length);
  const simulation = local.simulateTransaction(deploy);
  assert.ok(!(simulation instanceof FailedTransactionMetadata), simulation.meta().logs().join("\n"));
  const receipt = local.sendTransaction(deploy);
  assert.ok(receipt instanceof TransactionMetadata, receipt.meta?.().logs().join("\n"));
  const [programData] = PublicKey.findProgramAddressSync([program.publicKey.toBuffer()], LOADER);
  assert.equal(classify(local.getAccount(program.publicKey), local.getAccount(programData), binary,
    programData, authority.publicKey.toBase58()), "matching");
  assert.equal(local.getAccount(replacement.publicKey), null);
  t.diagnostic(`Loader simulation legacy=${oldAttempt.meta().computeUnitsConsumed()} CU, v3=${simulation.meta().computeUnitsConsumed()} CU; completed ${planned.pending.length} ranges`);
});
