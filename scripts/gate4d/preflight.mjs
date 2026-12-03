import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { clusterApiUrl, Connection, PublicKey } from "@solana/web3.js";
import { APPROVED } from "../../services/deploy/manifest.mjs";
import { DATA, ID, LOADER, classify } from "../../services/deploy/preflight.mjs";
import { verifyCandidate } from "../../services/deploy/sbpfv3-candidate.mjs";

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const FEATURES = {
  resizeOnUpgrade: new PublicKey("EhisBfVtGvEA8bVCVN5VMaYEaX6iTfoUrmcDi8LY7Kxy"),
  removeExtend: new PublicKey("5Ach9H8V5NCNDQg7Md6HnJmVttF3tzHwiWWucnnFd4jz"),
};
const featureOwner = new PublicKey("Feature111111111111111111111111111111111111");
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const load = path => readFile(new URL("../../" + path, import.meta.url));
let phase = "local artifact validation";
try {
  const [baseline, oldIdl, pilot, exit, idl] = await Promise.all([
    load("target/deploy/adaptive_perps.so"), load("packages/idl/adaptive_perps.json"),
    load("target/gate4d/adaptive_perps.so"), load("target/gate4d/exit/adaptive_perps.so"),
    load("packages/idl/pilot/adaptive_perps.json"),
  ]);
  verifyCandidate(baseline, oldIdl);
  if (JSON.parse(idl).address !== ID.toBase58() || pilot.equals(exit)
      || [pilot, exit].some(elf => elf.length < 64 || elf.readUInt32BE(0) !== 0x7f454c46
        || elf.readUInt16LE(18) !== 0xf7 || elf.readUInt32LE(48) !== 3)) throw new Error("Invalid pilot artifacts");

  phase = "verify public Devnet genesis";
  const rpc = new Connection(clusterApiUrl("devnet"), {
    commitment: "confirmed", disableRetryOnRateLimit: true,
    fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(10_000) }),
  });
  if (await rpc.getGenesisHash() !== DEVNET_GENESIS) throw new Error("Invalid cluster");

  phase = "reconcile Gate 4C program, authority and loader features";
  const { context, value: [program, data, payer, resize, remove] } = await rpc.getMultipleAccountsInfoAndContext([
    ID, DATA, new PublicKey(APPROVED.deployer), FEATURES.resizeOnUpgrade, FEATURES.removeExtend,
  ]);
  if (classify(program, data, baseline) !== "matching" || !payer) throw new Error("Unsupported starting point");
  function active(feature) {
    if (!feature) return false;
    if (!feature.owner.equals(featureOwner) || !feature.data.length) throw new Error("Invalid feature account");
    if (feature.data[0] === 0) return false;
    if (feature.data[0] !== 1 || feature.data.length < 9) throw new Error("Invalid feature state");
    return feature.data.readBigUInt64LE(1) <= BigInt(context.slot);
  }
  const resizeOnUpgrade = active(resize);
  const removeExtend = active(remove);
  const oldBytes = baseline.length;
  const extensionBytes = Math.max(0, pilot.length - oldBytes);
  if (removeExtend && !resizeOnUpgrade && extensionBytes) throw new Error("No available loader extension path");
  phase = "read current rent";
  const [bufferRent, dataRent] = await Promise.all([
    rpc.getMinimumBalanceForRentExemption(37 + pilot.length),
    rpc.getMinimumBalanceForRentExemption(45 + pilot.length),
  ]);
  if (bufferRent <= 0 || dataRent <= 0) throw new Error("Invalid rent quote");
  const dataRentIncrease = Math.max(0, dataRent - data.lamports);
  const grossRent = bufferRent + dataRentIncrease;
  console.log(JSON.stringify({
    cluster: "devnet", slot: context.slot, program: ID.toBase58(), programData: DATA.toBase58(),
    upgradeAuthority: APPROVED.upgrade, oldBytes, resizeOnUpgrade, removeExtend, extensionBytes,
    pilot: { bytes: pilot.length, sha256: digest(pilot) }, exit: { bytes: exit.length, sha256: digest(exit) },
    idlSha256: digest(idl), payerLamports: payer.lamports, bufferRentLamports: bufferRent,
    dataRentIncreaseLamports: dataRentIncrease, conservativePeakRentLamports: grossRent,
    rentShortfallBeforeFeesLamports: Math.max(0, grossRent - payer.lamports),
  }, null, 2));
} catch {
  console.error("Read-only Gate 4D preflight could not complete at " + phase + ".");
  process.exitCode = 1;
}
