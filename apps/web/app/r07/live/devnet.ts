import { Connection, PublicKey } from "@solana/web3.js";
import { DEFAULT_MINT, marketIdentity, PUMPSWAP_PROGRAM } from "@adaptive-perps/sdk/market";

export const DEVNET_RPC = "https://api.devnet.solana.com";
export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
export { DEFAULT_MINT };
export const MINT = new PublicKey(DEFAULT_MINT);
export const { market: MARKET, pool: SOURCE_POOL } = marketIdentity(MINT);
export const SOURCE_PROGRAM = PUMPSWAP_PROGRAM;

export function terminalConnection(mint = DEFAULT_MINT) {
  return new Connection("http://127.0.0.1:1", {
    commitment: "confirmed",
    disableRetryOnRateLimit: true,
    fetch: (_url, options) => fetch(mint === DEFAULT_MINT ? "/api/terminal" : `/api/terminal?mint=${encodeURIComponent(mint)}`, {
      ...options, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(18_000),
    }),
  });
}

export async function verifyDevnet(connection: Connection) {
  if (await connection.getGenesisHash() !== DEVNET_GENESIS) {
    throw new Error("The RPC is not connected to Solana Devnet.");
  }
}
