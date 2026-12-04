import { Connection, PublicKey } from "@solana/web3.js";

export const DEVNET_RPC = "https://api.devnet.solana.com";
export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
export const MARKET = new PublicKey("6tHufjgeaZdhTvDqSv1aMGBEVz69isf1aEavZqfY8WgB");
export const MINT = new PublicKey("5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2");
export const SOURCE_POOL = new PublicKey("4w2cysotX6czaUGmmWg13hDpY4QEMG2CzeKYEQyK9Ama");
export const SOURCE_PROGRAM = new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA");

export function terminalConnection() {
  return new Connection("http://127.0.0.1:1", {
    commitment: "confirmed",
    disableRetryOnRateLimit: true,
    fetch: (_url, options) => fetch("/api/terminal", {
      ...options, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(18_000),
    }),
  });
}

export async function verifyDevnet(connection: Connection) {
  if (await connection.getGenesisHash() !== DEVNET_GENESIS) {
    throw new Error("The RPC is not connected to Solana Devnet.");
  }
}
