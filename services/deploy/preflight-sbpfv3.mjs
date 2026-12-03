// This review entry point uses public RPC and cannot sign or send.
import { readFile } from "node:fs/promises";
import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import { dardoInstructions } from "../../packages/sdk/instructions.ts";
import { ID, DATA, uploadBudget } from "./preflight.mjs";
import { APPROVED, BIN_SHA, IDL_SHA, LP_AMOUNT, MARGIN_AMOUNT, RECOVERY_BUFFER, ROLE_FLOORS } from "./manifest.mjs";
import { verifyCandidate, CANDIDATE_SHA } from "./sbpfv3-candidate.mjs";
import { deploymentFeatures } from "./sbpfv3-features.mjs";
import { replaceBuffer, verifyLegacyBuffer } from "./sbpfv3-buffer.mjs";
import { writeChunkSize, writeTransaction } from "./upload-plan.mjs";

async function main() {
  const binary = await readFile("target/deploy/adaptive_perps.so");
  verifyCandidate(binary, await readFile("packages/idl/adaptive_perps.json"));
  const connection = new Connection("https://api.devnet.solana.com", { commitment: "confirmed",
    fetch: (url, options) => fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(8000) }) });
  const genesis = await connection.getGenesisHash();
  if (genesis !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("Unexpected network");
  const version = await connection.getVersion();
  const features = await deploymentFeatures(connection);
  const oldBuffer = new PublicKey(RECOVERY_BUFFER);
  const roles = Object.entries(APPROVED);
  const roleKeys = Object.fromEntries(roles.map(([role, address]) => [role, new PublicKey(address)]));
  const { context, value: [program, data, oldInfo, ...accounts] } =
    await connection.getMultipleAccountsInfoAndContext([ID, DATA, oldBuffer, ...Object.values(roleKeys)], "confirmed");
  if (program || data) throw new Error("Unexpected existing Program or ProgramData");
  verifyLegacyBuffer(oldInfo, roleKeys.upgrade);
  const balances = Object.fromEntries(roles.map(([role], i) => [role, accounts[i]?.lamports ?? 0]));

  const { blockhash } = await connection.getLatestBlockhash();
  const writeContext = { payer: roleKeys.deployer, authority: roleKeys.upgrade, buffer: oldBuffer, blockhash };
  const chunkSize = writeChunkSize(writeContext);
  const writeCount = Math.ceil(binary.length / chunkSize);
  const sampleWrite = writeTransaction(writeContext, 0, Buffer.alloc(chunkSize));
  const delayed = () => new Promise(resolve => setTimeout(resolve, 125));
  const { program: client } = dardoInstructions({ connection });
  const demoAccounts = ["globalConfig", "market", "marketBook", "sourceConfig", "priceFeed",
    "userMargin", "lpPosition", "tradePosition", "nativeVault", "nativeVault", "nativeVault"];
  const sizes = [36, binary.length + 45, ...demoAccounts.map(name => client.coder.accounts.size(name))];
  const rents = new Map();
  for (const size of new Set(sizes)) {
    await delayed();
    rents.set(size, await connection.getMinimumBalanceForRentExemption(size));
  }
  const candidateRent = rents.get(binary.length + 45);
  const programRent = rents.get(36);
  const rotation = new Transaction({ feePayer: roleKeys.deployer, recentBlockhash: blockhash }).add(...replaceBuffer({
    oldBuffer, newBuffer: DATA, payer: roleKeys.deployer, authority: roleKeys.upgrade, bytes: binary.length, candidateRent,
  }));
  const rotationFee = (await connection.getFeeForMessage(rotation.compileMessage())).value;
  const writeFee = (await connection.getFeeForMessage(sampleWrite.compileMessage())).value;
  if (![rotationFee, writeFee, ...rents.values()].every(v => Number.isSafeInteger(v) && v > 0)) {
    throw new Error("Devnet fee or rent quote unavailable");
  }
  const { uploadFeeEstimate, feeReserve } = uploadBudget(writeCount, writeFee);
  const roleTopUps = Object.entries(ROLE_FLOORS).reduce((sum, [role, floor]) => sum + Math.max(0, floor - balances[role]), 0);
  const demo = sizes.slice(2).reduce((sum, size) => sum + rents.get(size), LP_AMOUNT + MARGIN_AMOUNT + roleTopUps);
  const peakAfterRefund = candidateRent + programRent + demo + feeReserve + rotationFee;
  const minimumPayerAtStart = Math.max(rotationFee, peakAfterRefund - oldInfo.lamports);
  console.log(JSON.stringify({
    phase: "read-only review", genesis, version, features, slot: context.slot, programId: ID.toBase58(),
    upgrade: roleKeys.upgrade.toBase58(), oldBuffer: RECOVERY_BUFFER, oldElfSha256: BIN_SHA,
    candidateElfSha256: CANDIDATE_SHA, idlSha256: IDL_SHA, candidateBytes: binary.length,
    candidateElfFlags: "0x3", oldBufferRefund: oldInfo.lamports, balances, chunkSize, writeCount,
    candidateRent, programRent, demo, rotationFee, writeFee, uploadFeeEstimate, feeReserve,
    peakAfterRefund, minimumPayerAtStart, shortfall: Math.max(0, minimumPayerAtStart - balances.deployer),
  }, null, 2));
}

main().catch(error => {
  console.error(String(error.message).replace(/https?:\/\/\S+/g, "[public RPC]").slice(0, 240));
  process.exitCode = 1;
});
