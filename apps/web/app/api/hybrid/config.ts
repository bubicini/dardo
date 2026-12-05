import "server-only";
import { constants, openSync, fstatSync, readFileSync, closeSync } from "node:fs";
import { isAbsolute } from "node:path";
import { createHash } from "node:crypto";
import type { PublicKey } from "@solana/web3.js";
import { privateRpcConfig } from "../terminal/upstream";
import { parseHybridManifest } from "../../../../../services/hybrid/manifest.mjs";

function localFile(path: string | undefined, limit: number) {
  if (!path || !isAbsolute(path)) throw new Error("Private artifact path required");
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size <= 0 || stat.size > limit || (stat.mode & 0o022) !== 0 ||
        (typeof process.getuid === "function" && stat.uid !== process.getuid())) throw new Error("Private artifact invalid");
    const bytes = readFileSync(fd);
    if (bytes.length !== stat.size) throw new Error("Private artifact changed");
    return bytes;
  } finally { closeSync(fd); }
}
function load() {
  if (process.env.DARDO_PRIVATE_HYBRID !== "1" || !process.env.DARDO_HELIUS_BUDGET_DB) return null;
  const rpc = privateRpcConfig(process.env);
  if (!rpc) return null;
  const origin = process.env.DARDO_HYBRID_ORIGIN;
  if (!origin || !(origin === rpc.codespace || origin === "http://localhost:3000" || origin === "http://127.0.0.1:3000")) return null;
  try {
    const manifest = parseHybridManifest(JSON.parse(localFile(process.env.DARDO_HYBRID_MANIFEST, 32768).toString("utf8")));
    const idlBytes = localFile(process.env.DARDO_HYBRID_IDL, 1_048_576);
    if (createHash("sha256").update(idlBytes).digest("hex") !== "7fd1fbd75a58d0242017b70136778f0a7d4a49e2ef459997dca639172c9f8348") return null;
    return { rpc, origin, manifest, idlBytes };
  } catch { return null; }
}
let config: ReturnType<typeof load> | undefined;
export function hybridConfig() { return config === undefined ? (config = load()) : config; }
export function hybridMarketMints(): string[] {
  return hybridConfig()?.manifest.markets.map((m: { readonly mint: PublicKey }) => m.mint.toBase58()) ?? [];
}
