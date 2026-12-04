// Native loader auto-resize rehearsal only. No external RPC or real signers.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, openSync, closeSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import net from "node:net";
import { Connection, Keypair, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { LOADER } from "../../services/deploy/upload-plan.mjs";
import { artifact, checkedIdl, FEATURES, METADATA, program, programData,
  upgradeInstructions, verifyBuffer, verifyDeployment } from "../../services/deploy/gate5e-rehearsal.mjs";

const rpc = "http://127.0.0.1:18899";
const [priorPath, nextPath] = process.argv.slice(2).map(p => resolve(p));
assert.ok(priorPath && nextPath && process.argv.length === 4, "Supply previous and candidate ELF paths");
const previous = artifact(priorPath, "previous"), candidate = artifact(nextPath, "candidate");
checkedIdl();
const env = { PATH: process.env.PATH, HOME: process.env.HOME, LANG: "C", RAYON_NUM_THREADS: "2", NO_PROXY: "127.0.0.1,localhost" };
delete process.env.NODE_USE_ENV_PROXY;
assert.match(execFileSync("solana-test-validator", ["--version"], { env, encoding: "utf8" }), /\b4\.5\.0-rc\.1\b/);
const port = net.createServer();
await new Promise((resolve, reject) => { port.once("error", reject); port.listen(18899, "127.0.0.1", resolve); });
await new Promise(resolve => port.close(resolve));
const dir = mkdtempSync(join(tmpdir(), "dardo-native-resize-"));
const payer = Keypair.generate(), authority = Keypair.generate();
function seed(label, elf) {
  const key = Keypair.generate().publicKey;
  const header = Buffer.alloc(METADATA.buffer);
  header.writeUInt32LE(1); header[4] = 1;
  authority.publicKey.toBuffer().copy(header, 5);
  const path = join(dir, label + ".json");
  // Seed overfunded, exact-size buffers. Excess rent must be returned by loader.
  writeFileSync(path, JSON.stringify({ pubkey: key.toBase58(), account: {
    lamports: 6_000_000_000, data: [Buffer.concat([header, elf]).toString("base64"), "base64"],
    owner: LOADER.toBase58(), executable: false, rentEpoch: 0,
  }}), { mode: 0o600 });
  return { key, path };
}
const next = seed("candidate", candidate), recovery = seed("previous", previous);
let child, logFd, passed = false;
try {
  logFd = openSync(join(dir, "validator.log"), "w", 0o600);
  child = spawn("solana-test-validator", [
    "--ledger", join(dir, "ledger"), "--bind-address", "127.0.0.1",
    "--rpc-port", "18899", "--faucet-port", "19900", "--gossip-port", "18903",
    "--dynamic-port-range", "18910-18940", "--limit-blockstore-size", "10000",
    "--deactivate-feature", FEATURES.removeExtend,
    "--mint", payer.publicKey.toBase58(),
    "--upgradeable-program", program.toBase58(), priorPath, authority.publicKey.toBase58(),
    "--account", next.key.toBase58(), next.path,
    "--account", recovery.key.toBase58(), recovery.path,
  ], { env, stdio: ["ignore", logFd, logFd] });
  let spawnError;
  child.once("error", e => { spawnError = e; });
  const connection = new Connection(rpc, { commitment: "finalized", disableRetryOnRateLimit: true });
  let healthy = false;
  for (let i = 0; i < 90; i++) {
    if (spawnError) throw spawnError;
    if (child.exitCode !== null || child.signalCode !== null) throw Error("Native validator exited");
    try {
      const response = await fetch(rpc + "/health", { signal: AbortSignal.timeout(1000) });
      if (response.ok && (await response.text()).trim() === "ok") { healthy = true; break; }
    } catch {}
    await sleep(1000);
  }
  assert.ok(healthy, "Native validator did not become healthy");
  const genesis = await connection.getGenesisHash();
  assert.notEqual(genesis, "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG");
  assert.notEqual(genesis, "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp");
  const slot = await connection.getSlot("finalized");
  const feature = await connection.getAccountInfo(new PublicKey(FEATURES.autoResize));
  assert.ok(feature && feature.owner.toBase58() === "Feature111111111111111111111111111111111111");
  assert.equal(feature.data[0], 1);
  assert.ok(feature.data.readBigUInt64LE(1) <= BigInt(slot));
  const removed = await connection.getAccountInfo(new PublicKey(FEATURES.removeExtend));
  assert.ok(!removed || removed.data[0] === 0 || removed.data.readBigUInt64LE(1) > BigInt(slot));
  const initialProgram = await connection.getAccountInfo(program);
  const read = async elf => {
    const data = await connection.getAccountInfo(programData);
    const result = verifyDeployment(await connection.getAccountInfo(program), data, elf, authority.publicKey);
    assert.equal(data.lamports, await connection.getMinimumBalanceForRentExemption(METADATA.programData + elf.length));
    return result;
  };
  const prior = await read(previous);
  console.log(JSON.stringify({ stage: "native-ready", slot, capacity: prior.capacity, rent: prior.lamports, autoResize: true }));
  for (const [stage, buffer, from, to] of [
    ["upgrade", next.key, previous, candidate], ["rollback", recovery.key, candidate, previous],
  ]) {
    const before = await read(from);
    // A genesis deployment or a just-finalized upgrade cannot be upgraded
    // in its own slot. Wait for a strictly newer finalized bank before
    // quoting the blockhash and simulating either direction.
    let executionSlot = await connection.getSlot("finalized");
    for (let i = 0; executionSlot <= before.slot && i < 120; i++) {
      await sleep(500);
      executionSlot = await connection.getSlot("finalized");
    }
    assert.ok(executionSlot > before.slot, "No newer finalized bank after deployment");
    console.log(JSON.stringify({ stage: stage + "-ready", deploymentSlot: before.slot, finalizedSlot: executionSlot }));
    const bufferInfo = await connection.getAccountInfo(buffer);
    verifyBuffer(bufferInfo, to, authority.publicKey);
    const payerBefore = await connection.getBalance(payer.publicKey);
    const block = await connection.getLatestBlockhash("finalized");
    // Same loader instruction as the live plan; no manual Extend instruction.
    const tx = new Transaction({ feePayer: payer.publicKey, recentBlockhash: block.blockhash })
      .add(...upgradeInstructions(buffer, authority.publicKey, payer.publicKey).slice(1));
    const wire = new VersionedTransaction(tx.compileMessage());
    wire.sign([payer, authority]);
    const simulation = await connection.simulateTransaction(wire, { sigVerify: true, commitment: "finalized" });
    assert.equal(simulation.value.err, null, JSON.stringify(simulation.value.logs));
    const signature = await connection.sendRawTransaction(wire.serialize(), { preflightCommitment: "finalized", maxRetries: 1 });
    // Poll over HTTP only. A short-lived local validator must not leave
    // web3.js signature WebSocket reconnect timers alive after shutdown.
    let finalized = false;
    for (let attempt = 0; attempt < 120; attempt++) {
      const { value: [status] } = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
      if (status) {
        assert.equal(status.err, null);
        if (status.confirmationStatus === "finalized") { finalized = true; break; }
      } else if (await connection.getBlockHeight("finalized") > block.lastValidBlockHeight) {
        throw Error("Local signature not found after blockhash expiry");
      }
      await sleep(500);
    }
    assert.ok(finalized, "Local finality not established within polling budget");
    const receipt = await connection.getTransaction(signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
    assert.ok(receipt?.meta && receipt.meta.err === null);
    const after = await read(to);
    assert.equal(after.slot, receipt.slot);
    assert.ok(after.slot > before.slot);
    assert.equal(after.padding, 0);
    assert.deepEqual(await connection.getAccountInfo(program), initialProgram);
    const remaining = await connection.getAccountInfo(buffer);
    assert.ok(!remaining || remaining.lamports === 0);
    const payerAfter = await connection.getBalance(payer.publicKey);
    assert.equal(payerBefore + before.lamports + bufferInfo.lamports - payerAfter - after.lamports, receipt.meta.fee);
    console.log(JSON.stringify({ stage, signature, slot: after.slot, capacity: after.capacity,
      padding: after.padding, sha256: after.payloadSha, rent: after.lamports,
      rentDelta: after.lamports - before.lamports, fee: receipt.meta.fee,
      computeUnits: receipt.meta.computeUnitsConsumed, bufferConsumed: true }));
  }
  assert.deepEqual((await read(previous)).payloadSha, prior.payloadSha);
  passed = true;
  console.log("NATIVE_AUTO_RESIZE_AND_ROLLBACK_PASS");
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    child.kill("SIGTERM");
    for (let i = 0; i < 30 && child.exitCode === null && child.signalCode === null; i++) await sleep(200);
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }
  if (logFd !== undefined) closeSync(logFd);
  if (!passed) {
    try { console.error(readFileSync(join(dir, "validator.log"), "utf8").split("\n").slice(-25).join("\n")); } catch {}
    console.error("NATIVE_REHEARSAL_BLOCKED");
  }
  rmSync(dir, { recursive: true, force: true });
}
