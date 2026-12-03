import { createHash } from "node:crypto";
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { BIN_SHA } from "./manifest.mjs";
import { LOADER, planChunks } from "./upload-plan.mjs";

export const BUFFER_HEADER = 37;
export const LEGACY_BYTES = 730088;
export const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

function bufferBytes(info, authority) {
  if (!info?.owner.equals(LOADER) || info.executable || info.data.length < BUFFER_HEADER
      || info.data.readUInt32LE(0) !== 1 || info.data[4] !== 1
      || !new PublicKey(info.data.subarray(5, BUFFER_HEADER)).equals(authority)) {
    throw new Error("Unexpected loader buffer identity or authority");
  }
  return info.data.subarray(BUFFER_HEADER);
}

export function verifyLegacyBuffer(info, authority) {
  const bytes = bufferBytes(info, authority);
  if (bytes.length !== LEGACY_BYTES || sha256(bytes) !== BIN_SHA) {
    throw new Error("Legacy buffer does not contain the exact approved ELF");
  }
  return bytes;
}

export function rotationState({ oldInfo, newInfo, authority, binary, chunkSize, candidateRent }) {
  if (oldInfo && !newInfo) {
    verifyLegacyBuffer(oldInfo, authority);
    return "ready";
  }
  if (!oldInfo && newInfo) {
    if (newInfo.lamports < candidateRent) throw new Error("Replacement buffer is underfunded");
    planChunks(binary, bufferBytes(newInfo, authority), chunkSize);
    return "rotated";
  }
  throw new Error("Ambiguous buffer rotation state; reconcile before writing");
}

// Build only. Capture both accounts in one confirmed snapshot, then simulate
// and sign only the ready state. Retain the replacement key/address on retries.
export function replaceBuffer({ oldBuffer, newBuffer, payer, authority, bytes, candidateRent }) {
  if (new Set([oldBuffer, newBuffer, payer, authority].map(key => key.toBase58())).size !== 4) {
    throw new Error("Buffer, payer and authority identities must be distinct");
  }
  const close = Buffer.alloc(4);
  close.writeUInt32LE(5); // UpgradeableLoaderInstruction::Close
  return [
    new TransactionInstruction({ programId: LOADER, data: close, keys: [
      { pubkey: oldBuffer, isSigner: false, isWritable: true },
      { pubkey: payer, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
    ] }),
    SystemProgram.createAccount({ fromPubkey: payer, newAccountPubkey: newBuffer,
      lamports: candidateRent, space: BUFFER_HEADER + bytes, programId: LOADER }),
    new TransactionInstruction({ programId: LOADER, data: Buffer.alloc(4), keys: [
      { pubkey: newBuffer, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: false, isWritable: false },
    ] }),
  ];
}
