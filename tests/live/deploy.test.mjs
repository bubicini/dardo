import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PublicKey } from "@solana/web3.js";
import { APPROVED } from "../../services/deploy/manifest.mjs";
import { artifactsValid, classify, DATA, LOADER } from "../../services/deploy/preflight.mjs";
import { verifyCandidate } from "../../services/deploy/sbpfv3-candidate.mjs";
import { confirmedWrite, smokeConserved } from "../../services/deploy/smoke.mjs";

test("preflight binds exact default SBF and IDL", () => {
  const binary = readFileSync("target/deploy/adaptive_perps.so");
  const idl = readFileSync("packages/idl/adaptive_perps.json");
  verifyCandidate(binary, idl);
  const legacy = gunzipSync(readFileSync("tests/fixtures/gate4c-legacy.elf.gz"));
  assert.ok(artifactsValid(legacy, idl));
  assert.throws(() => verifyCandidate(legacy, idl));
  assert.throws(() => verifyCandidate(readFileSync("target/fixtures/adaptive_perps.so"), idl));
  idl[0] ^= 1;
  assert.throws(() => verifyCandidate(binary, idl));
});

test("classifies loader state and refuses partial or wrong upgrade authority", () => {
  const binary = Buffer.from([12, 6]);
  const program = { owner: LOADER, executable: true, data: Buffer.alloc(36) };
  const data = { owner: LOADER, executable: false, data: Buffer.alloc(47) };
  program.data[0] = 2;
  DATA.toBuffer().copy(program.data, 4);
  data.data[0] = 3;
  data.data[12] = 1;
  new PublicKey(APPROVED.upgrade).toBuffer().copy(data.data, 13);
  binary.copy(data.data,45);
  assert.equal(classify(null,null,binary), "absent");
  assert.equal(classify(program,data,binary), "matching");
  assert.throws(()=>classify(program,null,binary), /partial/);
  data.data[13] ^= 1;
  assert.throws(()=>classify(program,data,binary), /authority/);
});

test("smoke rejects Mainnet transport and requires exact payout and reservation deltas", async () => {
  const before={free:7n,locked:10n,reserved:40n};
  const after={free:16n,locked:0n,reserved:0n};
  assert.ok(smokeConserved(before,after,9n,10n,40n));
  assert.equal(smokeConserved(before,{...after, free:17n},9n,10n,40n), false);
  await assert.rejects(confirmedWrite({ genesis:"mainnet" },null,null,[],"test"), /Devnet sender/);
});

test("market window requires all 300 seconds and rejects gaps", async () => {
  const { assessWindow } = await import("../../services/deploy/window.mjs");
  const points = Array.from({ length:61 },(_,i)=>({
    timestamp:400n+5n*BigInt(i), sourceSlot:100n+BigInt(i), mark:10n**18n, depth:60_000_000_000n,
  }));
  const { volatilityBps, spotFastBps, fastSlowBps, coverageSeconds }=assessWindow(points);
  assert.deepEqual([volatilityBps,spotFastBps,fastSlowBps,coverageSeconds],[0,0,0,300]);
  assert.equal(assessWindow(points.slice(1)),null);
  assert.equal(assessWindow(points.filter((_,i)=>i!==10&&i!==11)),null);
});
