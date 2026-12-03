import { createHash } from "node:crypto";
import { utils } from "@coral-xyz/anchor";
import { PublicKey, SystemProgram, SYSVAR_CLOCK_PUBKEY, SYSVAR_RENT_PUBKEY,
  TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { DATA, ID, LOADER, check } from "../../services/deploy/preflight.mjs";
import { APPROVED } from "../../services/deploy/manifest.mjs";
import { awaitBatch } from "../../services/deploy/upload-confirm.mjs";
import { planChunks, writeChunkSize, writeTransaction } from "../../services/deploy/upload-plan.mjs";
import { uploadBuffer } from "../../services/deploy/upload.mjs";
import { pause } from "../../services/live/runtime.mjs";

export const digest = bytes => createHash("sha256").update(bytes).digest("hex");
export const payer = new PublicKey(APPROVED.deployer);
export const authority = new PublicKey(APPROVED.upgrade);
export const header = 37;
const meta = (pubkey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
export function resolveArtifact(program, data, artifacts) {
  check(program?.owner.equals(LOADER) && program.executable && program.data.length === 36 &&
    program.data.readUInt32LE() === 2 && program.data.subarray(4).equals(DATA.toBuffer()) &&
    data?.owner.equals(LOADER) && !data.executable && data.data.length >= 45 &&
    data.data.readUInt32LE() === 3 && data.data[12] === 1 &&
    data.data.subarray(13, 45).equals(authority.toBuffer()), "Unknown ProgramData or authority");
  const entry = Object.entries(artifacts).find(([, elf]) => data.data.subarray(45, 45 + elf.length).equals(elf) &&
    data.data.subarray(45 + elf.length).every(byte => byte === 0));
  check(entry, "Unreviewed ProgramData");
  return entry[0];
}
export function bufferPayload(info, binary, chunkSize, expectedAuthority = authority) {
  const data = info?.data;
  check(info?.owner.equals(LOADER) && !info.executable && data.length === header + binary.length &&
    data.readUInt32LE() === 1 && data[4] === 1 && data.subarray(5, header).equals(expectedAuthority.toBuffer()),
  "Unexpected loader buffer");
  const payload = data.subarray(header);
  planChunks(binary, payload, chunkSize);
  return payload;
}
export function upgradeInstruction(buffer, keys = { payer, authority, program: ID, data: DATA }) {
  return new TransactionInstruction({ programId: LOADER, data: Buffer.from([3, 0, 0, 0]), keys: [
    meta(keys.data, true), meta(keys.program, true), meta(buffer, true), meta(keys.payer, true),
    meta(SYSVAR_RENT_PUBKEY), meta(SYSVAR_CLOCK_PUBKEY), meta(keys.authority, false, true),
  ] });
}
export async function bufferPlan(binary) {
  const seed = "dardo4d-" + digest(binary).slice(0, 24);
  const buffer = await PublicKey.createWithSeed(payer, seed, LOADER);
  const chunkSize = writeChunkSize({ payer, authority, buffer, blockhash: PublicKey.default.toBase58() });
  return { seed, buffer, chunkSize };
}
export function createBuffer(plan, binary, rent, keys = { payer, authority }) {
  return [SystemProgram.createAccountWithSeed({ fromPubkey: keys.payer, basePubkey: keys.payer,
    newAccountPubkey: plan.buffer, seed: plan.seed, lamports: rent, space: header + binary.length, programId: LOADER }),
  new TransactionInstruction({ programId: LOADER, data: Buffer.alloc(4),
    keys: [meta(plan.buffer, true), meta(keys.authority)] })];
}
export async function fee(connection, message) {
  const value = (await connection.getFeeForMessage(message, "confirmed")).value;
  check(Number.isSafeInteger(value) && value > 0, "Fee unavailable");
  return value;
}
export function message(blockhash, instructions, actor = payer) {
  return new TransactionMessage({ payerKey: actor, recentBlockhash: blockhash,
    instructions: [instructions].flat() }).compileToLegacyMessage();
}
export async function submit(connection, instructions, signers, label, actor = payer, minContextSlot) {
  const block = await connection.getLatestBlockhash({ commitment: "confirmed", minContextSlot });
  const tx = new VersionedTransaction(message(block.blockhash, instructions, actor));
  const simulation = await connection.simulateTransaction(tx, { sigVerify: false, commitment: "confirmed", minContextSlot });
  check(simulation.value.err === null, label + " simulation failed");
  tx.sign(signers);
  const signature = utils.bytes.bs58.encode(tx.signatures[0]);
  console.log(JSON.stringify({ label, signature }));
  check(await connection.sendRawTransaction(tx.serialize(), { maxRetries: 0, skipPreflight: false,
    preflightCommitment: "confirmed", minContextSlot }) === signature, "Unexpected RPC signature");
  const confirmation = await awaitBatch({ count: 1, lastValidBlockHeight: block.lastValidBlockHeight, sleep: pause,
    readStatuses: async () => (await connection.getSignatureStatuses([signature])).value,
    readHeight: () => connection.getBlockHeight("finalized") });
  check(confirmation.commitment === "confirmed", label + " not confirmed; reconcile before resuming");
  return { signature, slot: confirmation.minContextSlot, blockhash: block.blockhash };
}
export async function stageBinary(connection, binary, plan, rent, roles, readBuffer) {
  let info = await readBuffer();
  if (!info) {
    await submit(connection, createBuffer(plan, binary, rent), [roles.deployer.key], "initialize-reviewed-buffer");
    info = await readBuffer();
  }
  check(info?.lamports >= rent, "Buffer below current rent");
  await uploadBuffer({ connection, binary, initialBytes: bufferPayload(info, binary, plan.chunkSize),
    payer: roles.deployer.key, authority: roles.upgrade.key, buffer: plan.buffer,
    chunkSize: plan.chunkSize, readBuffer: async resolution =>
      bufferPayload(await readBuffer(resolution), binary, plan.chunkSize) });
  check(bufferPayload(await readBuffer(), binary, plan.chunkSize).equals(binary), "Incomplete reviewed buffer");
}
export async function quoteBinary(connection, binary, plan, info, blockhash) {
  const rent = await connection.getMinimumBalanceForRentExemption(header + binary.length);
  check(Number.isSafeInteger(rent) && rent > 0, "Buffer rent unavailable");
  const payload = info ? bufferPayload(info, binary, plan.chunkSize) : Buffer.alloc(binary.length);
  const pending = planChunks(binary, payload, plan.chunkSize).pending.length;
  const writeFee = await fee(connection, writeTransaction({ payer, authority, buffer: plan.buffer, blockhash },
    0, Buffer.alloc(plan.chunkSize)).compileMessage());
  const createFee = info ? 0 : await fee(connection, message(blockhash, createBuffer(plan, binary, rent)));
  const upgradeFee = await fee(connection, message(blockhash, upgradeInstruction(plan.buffer)));
  return { buffer: plan.buffer.toBase58(), bufferRent: rent, newBufferRent: info ? 0 : rent, pending,
    writeFee, createFee, upgradeFee, feeEstimate: pending * writeFee + createFee + upgradeFee,
    maximumFees: pending * writeFee * 3 + createFee + upgradeFee };
}
