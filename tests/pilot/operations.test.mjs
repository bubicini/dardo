import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, PublicKey, SYSVAR_CLOCK_PUBKEY, VersionedTransaction } from "@solana/web3.js";
import { utils } from "@coral-xyz/anchor";
import { FailedTransactionMetadata, TransactionMetadata } from "litesvm";
import { ID } from "../../services/deploy/preflight.mjs";
import { pilotInstructions } from "../../packages/sdk/pilot.ts";
import { replayDemo } from "../../scripts/gate4d/release-smoke.mjs";
import { submit } from "../../scripts/gate4d/release-loader.mjs";
import { createSvm } from "../support/litesvm.cjs";

test("Codespaces replay procedure runs actual 100x transactions and drains its balances", async () => {
  const local = createSvm();
  local.warpToSlot(10n);
  local.addProgramFromFile(ID, "target/gate4d/adaptive_perps.so");
  const roles = Object.fromEntries(["admin", "risk", "publisher", "trader", "keeper"].map(name => [name, { key: Keypair.generate() }]));
  for (const { key } of Object.values(roles)) assert.ok(local.airdrop(key.publicKey, 1_000_000_000n) instanceof TransactionMetadata);
  const [key, bump] = PublicKey.findProgramAddressSync([Buffer.from("config")], ID);
  const data = await pilotInstructions({}).program.coder.accounts.encode("globalConfig", {
    admin: roles.admin.key.publicKey, riskAuthority: roles.risk.key.publicKey, maxLeverage: 100, bump,
  });
  local.setAccount(key, { data, owner: ID, executable: false, lamports: Number(local.minimumBalanceForRentExemption(BigInt(data.length))) });
  const statuses = new Map();
  const connection = {
    getAccountInfo: async key => local.getAccount(key),
    getMultipleAccountsInfo: async keys => keys.map(key => local.getAccount(key)),
    async getMultipleAccountsInfoAndContext(keys) {
      const slot = local.getClock().slot + 1n;
      local.warpToSlot(slot);
      const clock = local.getClock();
      clock.unixTimestamp = 2_000_000_000n + slot * 5n;
      local.setClock(clock);
      const clockData = Buffer.alloc(40);
      clockData.writeBigInt64LE(clock.unixTimestamp, 32);
      return { context: { slot: Number(slot) }, value: keys.map(key =>
        key.equals(SYSVAR_CLOCK_PUBKEY) ? { data: clockData } : local.getAccount(key)) };
    },
    async getLatestBlockhash() { local.expireBlockhash(); return { blockhash: local.latestBlockhash(), lastValidBlockHeight: 500 }; },
    async simulateTransaction(tx) {
      // The simulation verifies the unsigned message in production. LiteSVM here
      // signs only the loopback packet using disposable test keys.
      tx.sign(tx.message.staticAccountKeys.slice(0, tx.message.header.numRequiredSignatures)
        .map(key => Object.values(roles).find(role => role.key.publicKey.equals(key)).key));
      const result = local.simulateTransaction(tx);
      assert.ok(!(result instanceof FailedTransactionMetadata), result.meta?.().logs().join("\n"));
      return { value: { err: null } };
    },
    async sendRawTransaction(bytes) {
      const tx = VersionedTransaction.deserialize(bytes);
      const result = local.sendTransaction(tx);
      assert.ok(result instanceof TransactionMetadata, result.meta?.().logs().join("\n"));
      const signature = utils.bytes.bs58.encode(tx.signatures[0]);
      statuses.set(signature, { err: null, confirmationStatus: "confirmed", slot: Number(local.getClock().slot) });
      return signature;
    },
    async getSignatureStatuses(signatures) { return { value: signatures.map(s => statuses.get(s)) }; },
  };
  const result = await replayDemo(connection, roles);
  assert.equal(result.state, "paused-and-flat");
  assert.equal(result.spent, "8000000");
  assert.equal(result.protocolFees, "720000");
  await assert.rejects(replayDemo(connection, roles), /use drain/);
  local.addProgramFromFile(ID, "target/gate4d/exit/adaptive_perps.so");
  assert.deepEqual(await replayDemo(connection, roles, true), result);
});

test("failed unsigned simulation never signs or sends the upgrade", async () => {
  let submissions = 0;
  const connection = {
    getLatestBlockhash: async () => ({ blockhash: PublicKey.default.toBase58() }),
    simulateTransaction: async tx => {
      assert.ok(tx.signatures.every(signature => signature.every(byte => byte === 0)));
      return { value: { err: "rejected" } };
    },
    sendRawTransaction: async () => { submissions++; },
  };
  await assert.rejects(submit(connection, [], [], "upgrade"), /simulation failed/);
  assert.equal(submissions, 0);
});

test("release inventory refuses wrong authority, unknown hash and padded nonzero data", async () => {
  const { DATA, LOADER } = await import("../../services/deploy/preflight.mjs");
  const { authority, resolveArtifact } = await import("../../scripts/gate4d/release-loader.mjs");
  const elf = Buffer.from([1, 2, 3, 4]);
  const program = { owner: LOADER, executable: true, data: Buffer.alloc(36) };
  program.data.writeUInt32LE(2);
  DATA.toBuffer().copy(program.data, 4);
  const data = { owner: LOADER, executable: false, data: Buffer.alloc(45 + elf.length + 1) };
  data.data.writeUInt32LE(3);
  data.data[12] = 1;
  authority.toBuffer().copy(data.data, 13);
  elf.copy(data.data, 45);
  assert.equal(resolveArtifact(program, data, { pilot: elf }), "pilot");
  data.data[49] = 1;
  assert.throws(() => resolveArtifact(program, data, { pilot: elf }), /Unreviewed/);
  data.data[49] = 0;
  assert.throws(() => resolveArtifact(program, data, { pilot: Buffer.from([9]) }), /Unreviewed/);
  data.data[13] ^= 1;
  assert.throws(() => resolveArtifact(program, data, { pilot: elf }), /authority/);
});
