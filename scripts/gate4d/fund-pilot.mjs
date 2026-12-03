// Owner-only Devnet funding. No mainnet or public secret output.
import { execFileSync } from "node:child_process";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { helius, requireCluster } from "../../services/live/runtime.mjs";
import { APPROVED } from "../../services/deploy/manifest.mjs";
import { requireCustodyLock } from "../../services/deploy/sbpfv3-custody.mjs";
import { fee, message, submit } from "./release-loader.mjs";

const assert = (ok, label) => { if (!ok) throw new Error(label); };
const custody = join(homedir(), ".dardo-custody");
const targets = {
  admin: [APPROVED.admin, 120_000_000],
  trader: ["6RidDTKXk2thdgyBYNnoKtPY9AWT2Wb4W64LA2wpn9wp", 20_000_000],
  publisher: ["TqeTqrZGpC4UMM1ffeiDgkxTVSL6sYmSgtZKJw7zfU6", 2_000_000],
  keeper: ["7iSoktwYU6FZsowRhZpqpFjhj69ws4dpEEEBeWcnFghg", 1_000_000],
};
let phase = "arguments";
try {
  assert(process.argv.length === 3 && process.argv[2] === "--confirm", "Explicit confirmation required");
  await requireCustodyLock(custody);
  phase = "read-only release preflight";
  const quote = JSON.parse(execFileSync("bash", ["scripts/gate4d/release.sh", "status"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
  assert(quote.phase === "baseline" && Number.isSafeInteger(quote.needed) && quote.needed > 0, "Unexpected preflight");
  const rpc = helius("devnet");
  await requireCluster(rpc);
  const c = rpc.connection;
  const payer = new PublicKey(APPROVED.deployer);
  const names = Object.keys(targets);
  const keys = [payer, ...names.map(name => new PublicKey(targets[name][0]))];
  phase = "read confirmed balances and calculate only missing funding";
  const read = (minContextSlot = quote.slot) => c.getMultipleAccountsInfoAndContext(keys, { commitment: "confirmed", minContextSlot });
  const before = await read();
  const balances = before.value.map(a => a?.lamports ?? 0);
  const floors = names.map(name => Math.max(targets[name][1], quote.demoFloors[name]));
  assert([...balances, ...floors].every(x => Number.isSafeInteger(x) && x >= 0), "Invalid balances or floors");
  const topups = floors.map((floor, i) => Math.max(0, floor - balances[i+1]));
  const instructions = topups.flatMap((lamports, i) => lamports ? [SystemProgram.transfer({
    fromPubkey: payer, toPubkey: keys[i+1], lamports
  })] : []);
  const total = topups.reduce((a,b) => a+b, 0);
  const block = await c.getLatestBlockhash({ commitment: "confirmed", minContextSlot: before.context.slot });
  const txFee = instructions.length ? await fee(c, message(block.blockhash, instructions, payer)) : 0;
  console.log(JSON.stringify({ phase: "funding-plan", slot: before.context.slot, deployerLamports: balances[0],
    requiredReserve: quote.needed, topups: Object.fromEntries(names.map((n,i)=>[n,topups[i]])),
    feeLamports: txFee, missingLamports: Math.max(0,quote.needed + total + txFee - balances[0]) }, null, 2));
  assert(balances[0] >= quote.needed + total + txFee, "Insufficient funds; nothing transferred");
  let confirmedSlot = before.context.slot;
  if (instructions.length) {
    phase = "verify local deployer signer";
    const handle = await open(join(custody,"dardo-deployer-keypair.json"),constants.O_RDONLY | constants.O_NOFOLLOW);
    let key;
    try {
      const s = await handle.stat();
      assert(s.isFile() && s.uid === process.getuid() && (s.mode & 0o777) === 0o600, "Invalid custody permissions");
      key = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(await handle.readFile("utf8"))));
    } finally { await handle.close(); }
    assert(key.publicKey.equals(payer), "Wrong payer");
    phase = "atomic Devnet-only topups";
    const receipt = await submit(c,instructions,[key],"pilot-role-funding",payer,before.context.slot);
    console.log(JSON.stringify(receipt));
    confirmedSlot = Math.max(confirmedSlot, receipt.slot);
  }
  phase = "reconcile confirmed balances";
  const after = await read(confirmedSlot);
  const actual = after.value.map(a=>a?.lamports??0);
  console.log(JSON.stringify({ slot:after.context.slot, deployer:actual[0], ...Object.fromEntries(names.map((n,i)=>[n,actual[i+1]])) },null,2));
  assert(actual[0]>=quote.needed && floors.every((floor,i)=>actual[i+1]>=floor), "Funding not reconciled");
  console.log("PASS: role funding and conservative deployment reserve");
} catch {
  console.error("Stopped at "+phase+". Do not repeat an uncertain send; reconcile confirmed balances first.");
  process.exitCode=1;
}
