import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { helius } from "../live/runtime.mjs";
import { ID, loadRoles, secure, withProgramKey } from "./preflight.mjs";
import { APPROVED, CANDIDATE, RECOVERY_BUFFER } from "./manifest.mjs";
import { requireCustodyLock, replacementCustody } from "./sbpfv3-custody.mjs";
import { DEVNET_DEPLOYMENT_SIGNATURE } from "./sbpfv3-candidate.mjs";
import { candidateOperations } from "./sbpfv3-operations.mjs";
import { smoke } from "./smoke.mjs";

async function main() {
  const [command, flag, ...extra] = process.argv.slice(2);
  if (extra.length || (command === "status" ? flag !== undefined
    : !["rotate", "resume", "smoke"].includes(command) || flag !== "--confirm")) {
    throw new Error("Use status or explicitly confirm rotate, resume, or smoke");
  }
  const custody = join(homedir(), ".dardo-custody");
  if (command !== "status") {
    await secure(custody, true);
    await requireCustodyLock(custody);
  }
  const binary = await readFile("target/deploy/adaptive_perps.so");
  const idl = await readFile("packages/idl/adaptive_perps.json");
  const roleKeys = Object.fromEntries(Object.entries(APPROVED).map(([role, key]) => [role, new PublicKey(key)]));
  const operations = await candidateOperations({ rpc: helius("devnet"), binary, idl, program: ID,
    oldBuffer: new PublicKey(RECOVERY_BUFFER), roleKeys, roles: command === "status" ? null : await loadRoles(),
    loadReplacement: replacementCustody(custody), withProgramKey, deploymentHint: DEVNET_DEPLOYMENT_SIGNATURE });
  if (command === "smoke") {
    await smoke(await operations.smokeContext(), new PublicKey(CANDIDATE.mint), CANDIDATE.migration);
  } else {
    const result = await operations[command]();
    console.log(JSON.stringify(result, null, 2));
  }
}

main().catch(error => {
  const message = error.message;
  console.error(/^[A-Za-z][A-Za-z0-9 .;:,-]{1,130}$/.test(message) ? message : "SBPFv3 operation stopped. Reconcile status before retrying.");
  process.exitCode = 1;
});
