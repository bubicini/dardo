import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction,
} from "@solana/web3.js";
import { FailedTransactionMetadata, TransactionMetadata } from "litesvm";
import { unsignedFinalization } from "../../services/deploy/finalization-message.mjs";
import { LOADER, planChunks, writeTransaction } from "../../services/deploy/upload-plan.mjs";
import { bufferPayload, createBuffer, upgradeInstruction } from "../../scripts/gate4d/release-loader.mjs";
import { createSvm } from "../support/litesvm.cjs";

test("loader extends Gate 4C ProgramData and can upgrade and restore without changing Program ID", async t => {
  const svm = createSvm();
  svm.warpToSlot(10n);
  const payer = Keypair.generate();
  const authority = Keypair.generate();
  const program = Keypair.generate();
  const programData = PublicKey.findProgramAddressSync([program.publicKey.toBuffer()], LOADER)[0];
  const baseline = readFileSync("target/deploy/adaptive_perps.so");
  const candidate = readFileSync("target/gate4d/adaptive_perps.so");
  const exit = readFileSync("target/gate4d/exit/adaptive_perps.so");
  assert.ok(candidate.length > exit.length && exit.length > baseline.length);
  const rent = n => Number(svm.minimumBalanceForRentExemption(BigInt(n)));
  assert.ok(svm.airdrop(payer.publicKey, 10_000_000_000n) instanceof TransactionMetadata);
  function buffer(elf) {
    const key = Keypair.generate().publicKey;
    const header = Buffer.alloc(37);
    header.writeUInt32LE(1);
    header[4] = 1;
    authority.publicKey.toBuffer().copy(header, 5);
    svm.setAccount(key, { owner: LOADER, executable: false, data: Buffer.concat([header, elf]), lamports: rent(37 + elf.length) });
    return key;
  }
  function advance() {
    svm.warpToSlot(svm.getClock().slot + 1n);
    svm.expireBlockhash();
  }
  const init = unsignedFinalization({ payer: payer.publicKey, program: program.publicKey, buffer: buffer(baseline),
    authority: authority.publicKey, bytes: baseline.length, rent: rent(36), blockhash: svm.latestBlockhash() });
  init.sign([payer, authority, program]);
  const deployed = svm.sendTransaction(init);
  assert.ok(deployed instanceof TransactionMetadata, deployed.meta?.().logs().join("\n"));
  const programBytes = svm.getAccount(program.publicKey).data;

  const meta = (pubkey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
  function instruction(discriminator, keys, value) {
    const data = Buffer.alloc(value === undefined ? 4 : 8);
    data.writeUInt32LE(discriminator);
    if (value !== undefined) data.writeUInt32LE(value, 4);
    return new TransactionInstruction({ programId: LOADER, keys, data });
  }
  function transaction(ix, extra = []) {
    advance();
    const tx = new Transaction({ feePayer: payer.publicKey, recentBlockhash: svm.latestBlockhash() }).add(...[ix].flat());
    tx.sign(payer, ...extra);
    return tx;
  }
  const keys = { payer: payer.publicKey, authority: authority.publicKey,
    program: program.publicKey, data: programData };
  const seed = "dardo4d-loader-test";
  const pending = await PublicKey.createWithSeed(keys.payer, seed, LOADER);
  const created = svm.sendTransaction(transaction(createBuffer({ buffer: pending, seed }, candidate,
    rent(37 + candidate.length), keys)));
  assert.ok(created instanceof TransactionMetadata, created.meta?.().logs().join("\n"));
  const bytes = Buffer.alloc(candidate.length);
  bytes.set(candidate.subarray(0, 840));
  // Use one real loader Write, then reconstruct and reconcile a partial stage.
  advance();
  const write = writeTransaction({ payer: keys.payer, authority: keys.authority,
    buffer: pending, blockhash: svm.latestBlockhash() }, 0, candidate.subarray(0, 840));
  write.sign(payer, authority);
  assert.ok(svm.sendTransaction(write) instanceof TransactionMetadata);
  const staged = svm.getAccount(pending);
  assert.deepEqual(bufferPayload(staged, candidate, 840, keys.authority), bytes);
  assert.ok(!planChunks(candidate, bytes, 840).pending.some(row => row.offset === 0));
  assert.throws(() => bufferPayload(staged, candidate, 840, keys.payer), /Unexpected loader buffer/);
  // Populate the remaining ranges for the upgrade and rollback assertions.
  candidate.copy(staged.data, 37);
  svm.setAccount(pending, staged);
  const upgrade = buffer => upgradeInstruction(buffer, keys);
  const tooBig = svm.simulateTransaction(transaction(upgrade(pending), [authority]));
  assert.ok(tooBig instanceof FailedTransactionMetadata);
  assert.match(tooBig.meta().logs().join("\n"), /too small|not large enough/i);
  assert.ok(svm.getAccount(pending));

  // This LiteSVM runtime supports the explicit ExtendProgram path.
  const extend = instruction(6, [
    meta(programData, true), meta(program.publicKey, true),
    meta(SystemProgram.programId), meta(payer.publicKey, true, true),
  ], candidate.length - baseline.length);
  const extended = svm.sendTransaction(transaction(extend));
  assert.ok(extended instanceof TransactionMetadata, extended.meta?.().logs().join("\n"));
  const capacity = svm.getAccount(programData).data.length;
  assert.equal(capacity, 45 + candidate.length);
  assert.equal(svm.getAccount(programData).lamports, rent(capacity));

  for (const [elf, key] of [[candidate, pending], [exit, buffer(exit)], [baseline, buffer(baseline)]]) {
    const tx = transaction(upgrade(key), [authority]);
    const simulation = svm.simulateTransaction(tx);
    assert.ok(!(simulation instanceof FailedTransactionMetadata), simulation.meta().logs().join("\n"));
    const result = svm.sendTransaction(tx);
    assert.ok(result instanceof TransactionMetadata, result.meta?.().logs().join("\n"));
    assert.deepEqual(svm.getAccount(program.publicKey).data, programBytes);
    const current = svm.getAccount(programData).data;
    assert.ok(new PublicKey(current.subarray(13, 45)).equals(authority.publicKey));
    assert.deepEqual(current.subarray(45, 45 + elf.length), elf);
    assert.ok(current.subarray(45 + elf.length).every(byte => byte === 0));
    assert.equal(svm.getAccount(key), null);
  }
  t.diagnostic(`ProgramData extended by ${candidate.length - baseline.length} bytes, delta ${rent(capacity) - rent(45 + baseline.length)} lamports; peak buffer rent ${rent(37 + candidate.length)} lamports`);
});
