import anchor from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { LOADER } from "./upload-plan.mjs";

// Agave 4.5 may send transaction v1. Read compiled RPC JSON so older web3.js
// does not have to deserialize the v1 wire message.
export async function findDeploymentReceipt(connection, programId, hint) {
  const newest = await connection.getSignaturesForAddress(programId, { limit: 12 }, "confirmed");
  const signatures = new Set([hint, ...newest.filter(row => !row.err).map(row => row.signature)]
    .filter(value => typeof value === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(value)));
  const [programData] = PublicKey.findProgramAddressSync([programId.toBuffer()], LOADER);
  for (const signature of signatures) {
    const response = await fetch(connection.rpcEndpoint, {
      method: "POST", headers: { "content-type": "application/json" }, redirect: "error",
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [
        signature, { commitment: "confirmed", encoding: "json", maxSupportedTransactionVersion: 1 },
      ] }),
    });
    if (!response.ok) throw new Error("Deployment receipt RPC unavailable");
    const { result, error } = await response.json();
    if (error) throw new Error("Deployment receipt RPC rejected the request");
    if (result?.meta?.err !== null || result.transaction?.signatures?.[0] !== signature
        || !Number.isSafeInteger(result.slot) || result.slot < 0) continue;
    const { accountKeys, instructions } = result.transaction.message ?? {};
    const loaded = result.meta.loadedAddresses;
    if (!Array.isArray(accountKeys) || !Array.isArray(instructions)) continue;
    const keys = [...accountKeys, ...(loaded?.writable ?? []), ...(loaded?.readonly ?? [])];
    const deployed = instructions.some(ix => {
      if (keys[ix.programIdIndex] !== LOADER.toBase58() || keys[ix.accounts?.[1]] !== programData.toBase58()
          || keys[ix.accounts?.[2]] !== programId.toBase58() || typeof ix.data !== "string") return false;
      const data = Buffer.from(anchor.utils.bytes.bs58.decode(ix.data));
      return data.length === 12 && data.readUInt32LE(0) === 2; // DeployWithMaxDataLen.
    });
    if (deployed) return { signature, slot: result.slot };
  }
  throw new Error("Matching program found but confirmed deployment receipt is unavailable");
}
