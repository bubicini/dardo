import { PublicKey } from "@solana/web3.js";
import { DARDO_PROGRAM_ID } from "./instructions.ts";

export const WRAPPED_SOL = new PublicKey("So11111111111111111111111111111111111111112");
export const PUMP_PROGRAM = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
export const PUMPSWAP_PROGRAM = new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA");

export function marketIdentity(mint: PublicKey) {
  if (mint.equals(WRAPPED_SOL) || mint.equals(PublicKey.default)) throw new Error("Invalid base mint");
  const [market, bump] = PublicKey.findProgramAddressSync(
    [Buffer.from("market"), mint.toBytes(), WRAPPED_SOL.toBytes(), Uint8Array.of(1, 0)], DARDO_PROGRAM_ID,
  );
  const [source] = PublicKey.findProgramAddressSync([Buffer.from("source-config"), market.toBytes()], DARDO_PROGRAM_ID);
  const [creator] = PublicKey.findProgramAddressSync([Buffer.from("pool-authority"), mint.toBytes()], PUMP_PROGRAM);
  const [pool] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool"), Buffer.alloc(2), creator.toBytes(), mint.toBytes(), WRAPPED_SOL.toBytes()], PUMPSWAP_PROGRAM,
  );
  return { mint, market, bump, source, pool };
}

export const DEFAULT_MINT = "5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2";

// Operator admission is explicit. Discovery never mutates this list.
export function executionMints(value = "") {
  const entries = value ? value.split(",").map(mint => mint.trim()) : [];
  if (entries.length > 7) throw new Error("Too many configured execution markets");
  for (const mint of entries) {
    if (new PublicKey(mint).toBase58() !== mint) throw new Error("Invalid configured mint");
    marketIdentity(new PublicKey(mint));
  }
  return [...new Set([DEFAULT_MINT, ...entries])];
}
