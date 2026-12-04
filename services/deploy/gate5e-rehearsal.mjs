import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ComputeBudgetProgram, PublicKey, SystemProgram, SYSVAR_CLOCK_PUBKEY, SYSVAR_RENT_PUBKEY,
  TransactionInstruction } from "@solana/web3.js";
import { LOADER } from "./upload-plan.mjs";
import { IDL_SHA, PROGRAM_ID } from "./manifest.mjs";

export const BUILD = Object.freeze({
  previous: { bytes: 640832, sha: "d6ec0d80f8c154569b2ed821a167af7fa005bf9da4a32a45c1ac0a2a7937b2b9" },
  candidate: { bytes: 640856, sha: "af960652306452d1ef2cababa8a34a23b7a7ffaaf7b44c65688988945189418b" },
});
export const FEATURES = Object.freeze({
  sbpfV3: "5cC3foj77CWun58pC51ebHFUWavHWKarWyR5UUik7dnC",
  rejectLegacy: "B8JJXCy5amZyWG9r7EnUYLwzXSXTxG7GZ1qZ1qggo83g",
  minimumExtend: "YbbRLkvenrocjGPGyoQE4wjnvYzTgfsk38NFmcYK7a5",
  autoResize: "EhisBfVtGvEA8bVCVN5VMaYEaX6iTfoUrmcDi8LY7Kxy",
  removeExtend: "5Ach9H8V5NCNDQg7Md6HnJmVttF3tzHwiWWucnnFd4jz",
});
export const MINIMUM_EXTEND_BYTES = 10240;
export const METADATA = { buffer: 37, program: 36, programData: 45 };
export const program = new PublicKey(PROGRAM_ID);
export const [programData] = PublicKey.findProgramAddressSync([program.toBuffer()], LOADER);
export const sha256 = data => createHash("sha256").update(data).digest("hex");

export function artifact(path, version) {
  const data = readFileSync(path);
  assert.equal(data.length, BUILD[version].bytes, "Unexpected ELF length");
  assert.equal(sha256(data), BUILD[version].sha, "Unexpected ELF SHA-256");
  assert.equal(data.subarray(0, 6).toString("hex"), "7f454c460201", "Expected little-endian ELF64");
  assert.equal(data.readUInt16LE(18), 247, "Expected BPF machine");
  assert.equal(data.readUInt32LE(48), 3, "Expected SBPFv3 flags");
  return data;
}

export function checkedIdl() {
  const raw = readFileSync(new URL("../../packages/idl/adaptive_perps.json", import.meta.url));
  assert.equal(sha256(raw), IDL_SHA, "Unexpected IDL SHA-256");
  const idl = JSON.parse(raw);
  assert.equal(idl.address, PROGRAM_ID, "Unexpected IDL program");
  return idl;
}

export function verifyDeployment(executable, deployment, expected, authority, capacity = expected.length) {
  assert.ok(executable?.owner.equals(LOADER) && executable.executable, "Program loader or executable flag mismatch");
  assert.ok(deployment?.owner.equals(LOADER) && !deployment.executable, "ProgramData loader or executable flag mismatch");
  assert.equal(executable.data.length, METADATA.program);
  assert.equal(executable.data.readUInt32LE(0), 2);
  assert.ok(new PublicKey(executable.data.subarray(4)).equals(programData), "Unexpected ProgramData address");
  assert.equal(deployment.data.length, METADATA.programData + capacity, "Unexpected ProgramData capacity");
  assert.equal(deployment.data.readUInt32LE(0), 3);
  assert.equal(deployment.data[12], 1, "ProgramData authority is absent");
  assert.ok(new PublicKey(deployment.data.subarray(13, 45)).equals(authority), "Unexpected upgrade authority");
  const bytes = deployment.data.subarray(METADATA.programData);
  assert.ok(bytes.subarray(0, expected.length).equals(expected), "ProgramData ELF mismatch");
  assert.ok(bytes.subarray(expected.length).every(byte => byte === 0), "ProgramData padding is nonzero");
  return { slot: Number(deployment.data.readBigUInt64LE(4)), capacity, padding: capacity - expected.length,
    lamports: deployment.lamports, payloadSha: sha256(bytes) };
}

export function verifyBuffer(buffer, expected, authority) {
  assert.ok(buffer?.owner.equals(LOADER) && !buffer.executable, "Unexpected buffer owner");
  assert.equal(buffer.data.length, METADATA.buffer + expected.length, "Unexpected buffer length");
  assert.equal(buffer.data.readUInt32LE(0), 1);
  assert.equal(buffer.data[4], 1);
  assert.ok(new PublicKey(buffer.data.subarray(5, METADATA.buffer)).equals(authority), "Unexpected buffer authority");
  assert.ok(buffer.data.subarray(METADATA.buffer).equals(expected), "Buffer ELF mismatch");
}

export function meta(pubkey, isWritable = false, isSigner = false) {
  return { pubkey, isWritable, isSigner };
}

export function extendInstruction(payer, bytes) {
  const data = Buffer.alloc(8);
  data.writeUInt32LE(6);
  data.writeUInt32LE(bytes, 4);
  return new TransactionInstruction({ programId: LOADER, data,
    keys: [meta(programData, true), meta(program, true), meta(SystemProgram.programId), meta(payer, true, true)] });
}

export function upgradeInstructions(buffer, authority, spill) {
  return [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    new TransactionInstruction({ programId: LOADER, data: Buffer.from([3, 0, 0, 0]), keys: [
      meta(programData, true), meta(program, true), meta(buffer, true), meta(spill, true),
      meta(SYSVAR_RENT_PUBKEY), meta(SYSVAR_CLOCK_PUBKEY), meta(authority, false, true),
    ] })];
}
