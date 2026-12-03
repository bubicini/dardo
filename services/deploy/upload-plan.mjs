import { ComputeBudgetProgram, PACKET_DATA_SIZE, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";

export const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
export const PRIORITY_MICROLAMPORTS = 100_000;
export const LEGACY_CHUNK_BYTES = 900;
export const PACKET_HEADROOM = 32;

export function writeTransaction({ payer, authority, buffer, blockhash }, offset, bytes, priority = true) {
  const tx = new Transaction({ feePayer: payer, recentBlockhash: blockhash });
  if (priority) tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICROLAMPORTS }));
  return tx.add(new TransactionInstruction({ programId: LOADER, data: encodeWrite(offset, bytes), keys: [
    { pubkey: buffer, isSigner: false, isWritable: true },
    { pubkey: authority, isSigner: true, isWritable: false },
  ] }));
}

export function writeChunkSize(context) {
  const wireSize = size => {
    const message = writeTransaction(context, 0, Buffer.alloc(size)).compileMessage();
    // Legacy shortvec signature count occupies one byte for these two signers.
    if (message.header.numRequiredSignatures !== 2) throw new Error("Distinct write signers required");
    return message.serialize().length + 1 + 2 * 64;
  };
  const limit = PACKET_DATA_SIZE - PACKET_HEADROOM;
  const chunkSize = LEGACY_CHUNK_BYTES - Math.max(0, wireSize(LEGACY_CHUNK_BYTES) - limit);
  if (chunkSize < 1 || wireSize(chunkSize) > limit) throw new Error("Cannot fit buffer write in packet budget");
  return chunkSize;
}

export function signedWrite(tx, payer, authority) {
  try { tx.sign(payer, authority); }
  catch { throw new Error("Buffer write signing failed. Run gate4c status"); }
  let bytes;
  try { bytes = tx.serialize(); }
  catch { throw new Error("Buffer write serialization failed. Run gate4c status"); }
  if (bytes.length > PACKET_DATA_SIZE - PACKET_HEADROOM) throw new Error("Buffer write exceeds packet budget");
  return bytes;
}

export function planChunks(binary, current, chunkSize) {
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1 || chunkSize > LEGACY_CHUNK_BYTES) {
    throw new Error("Invalid buffer write chunk size");
  }
  if (binary.length !== current.length || !current.every((v,i) => v === 0 || v === binary[i])) {
    throw new Error("Buffer differs from reviewed artifact");
  }
  const pending = [];
  let verifiedChunks = 0;
  for (let offset = 0; offset < binary.length; offset += chunkSize) {
    const bytes = binary.subarray(offset, offset + chunkSize);
    if (bytes.equals(current.subarray(offset, offset + bytes.length))) verifiedChunks++;
    else pending.push({offset, bytes});
  }
  return {pending, verifiedChunks, totalChunks: verifiedChunks + pending.length};
}
// Loader-v3 Write: u32 variant, u32 offset, u64 Vec length, then bytes.
export function encodeWrite(offset, bytes) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 0xffffffff ||
      !bytes.length || bytes.length > LEGACY_CHUNK_BYTES) throw new Error("Invalid write range");
  const data = Buffer.alloc(16 + bytes.length);
  data.writeUInt32LE(1, 0);
  data.writeUInt32LE(offset, 4);
  data.writeBigUInt64LE(BigInt(bytes.length), 8);
  bytes.copy(data, 16);
  return data;
}
// Never print raw CLI/RPC diagnostics; they can contain RPC credentials.
export function failureCategory(error) {
  if (error?.code === "ETIMEDOUT") return "timeout";
  const message = [error?.message, error?.stderr, error?.stdout].map(x => String(x ?? "")).join(" ");
  if (/429|too many requests|rate.limit/i.test(message)) return "rate limited";
  if (/insufficient (funds|lamports)|insufficient.*balance/i.test(message)) return "insufficient funds";
  if (/blockhash not found|blockhash.*expired/i.test(message)) return "blockhash expired";
  if (/authority.*(does not match|mismatch)|missing required signature/i.test(message)) return "authority or signature rejected";
  if (/invalid.*(elf|program data)|ELF error|verification failed/i.test(message)) return "program verification rejected";
  if (/write transactions failed|data writes to account failed/i.test(message)) return "buffer writes failed";
  if (/simulation failed|simulation error/i.test(message)) return "simulation rejected";
  if (/401|403|unauthorized|forbidden/i.test(message)) return "RPC authorization rejected";
  if (/connection|network|transport|fetch failed|socket|timed out/i.test(message)) return "transport error";
  return "unclassified error";
}
