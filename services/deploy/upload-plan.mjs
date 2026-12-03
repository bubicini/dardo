// Loader-v3 wire format: u32 variant (Write=1), u32 offset, u64 Vec length, bytes.
// No RPC, secrets or signing in these helpers; tested independently.
export const CHUNK_BYTES = 900;
export function planChunks(binary, current) {
  if (binary.length !== current.length || !current.every((v,i) => v === 0 || v === binary[i])) {
    throw new Error("Buffer differs from reviewed artifact");
  }
  const pending = [];
  let verifiedChunks = 0;
  for (let offset = 0; offset < binary.length; offset += CHUNK_BYTES) {
    const bytes = binary.subarray(offset, offset + CHUNK_BYTES);
    if (bytes.equals(current.subarray(offset, offset + bytes.length))) verifiedChunks++;
    else pending.push({offset, bytes});
  }
  return {pending, verifiedChunks, totalChunks: verifiedChunks + pending.length};
}
export function encodeWrite(offset, bytes) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 0xffffffff ||
      !bytes.length || bytes.length > CHUNK_BYTES) throw new Error("Invalid write range");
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
  if (/connection|network|timed out/i.test(message)) return "transport error";
  return "unclassified error";
}
