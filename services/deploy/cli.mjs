import { PublicKey } from "@solana/web3.js";
import { deploy, inspect, resume } from "./preflight.mjs";
import { CANDIDATE } from "./manifest.mjs";
import { smoke, sourceCandidate } from "./smoke.mjs";

async function main() {
  const [command, flag, mint, proof] = process.argv.slice(2);
  if (command === "status") {
    // Read-only chain reconciliation; no CLI upload, backup decryption or market sampling.
    const state = await inspect(false);
    console.log(JSON.stringify({ status: "read-only", ...state.report }, null, 2));
    return;
  }
  if (command === "preflight") {
    const state = await inspect(true);
    console.log(JSON.stringify(state.report,null,2));
    if (state.report.shortfall > 0) throw new Error("Preflight detects insufficient Devnet funds");
    console.log("Measuring continuous Mainnet market coverage for five minutes without transactions.");
    const { expected, window } = await sourceCandidate(new PublicKey(CANDIDATE.mint), CANDIDATE.migration, true);
    console.log(JSON.stringify({ preflight:"pass", pool:expected.pool.toBase58(), window }));
    return;
  }
  if (command === "candidate") {
    const { expected, createdAt, sample } = await sourceCandidate(new PublicKey(flag ?? CANDIDATE.mint), mint ?? (flag ? undefined : CANDIDATE.migration));
    console.log(JSON.stringify({pool:expected.pool.toBase58(),mint:expected.base.toBase58(),
      createdAt:createdAt.toString(), depth:sample.depth.toString(), slot:sample.sourceSlot.toString(), timestamp:sample.timestamp.toString()}));
    return;
  }
  if (flag !== "--confirm" || !["deploy", "resume", "smoke"].includes(command)) {
    throw new Error("Explicit --confirm required for Devnet writes");
  }
  if (command === "resume") {
    const state = await inspect(false);
    if (state.deployment !== "matching") await sourceCandidate(new PublicKey(CANDIDATE.mint), CANDIDATE.migration);
    console.log(JSON.stringify(await resume(state)));
  } else if (command === "deploy") {
    await sourceCandidate(new PublicKey(CANDIDATE.mint), CANDIDATE.migration);
    console.log(JSON.stringify(await deploy(await inspect(true))));
  } else {
    if (Boolean(mint) !== Boolean(proof)) throw new Error("Provide both mint and migration signature");
    await smoke(await inspect(false), new PublicKey(mint ?? CANDIDATE.mint), proof ?? CANDIDATE.migration);
  }
}

main().catch(error => {
  // Do not expose URL-bearing transport exceptions or paths with secrets.
  const message = error.message;
  console.error(/^[A-Za-z][A-Za-z0-9 .;:,-]{1,130}$/.test(message) ? message : "Gate 4C step failed. Check custody, artifact, RPC or confirmed state.");
  process.exitCode = 1;
});
