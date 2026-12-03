// Read-only diagnosis of the existing deployed candidate and oracle ring.
// No custody reads, signers, transaction construction or send path.
import { PublicKey, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import { DARDO_PROGRAM_ID, dardoInstructions, marketAccounts, traderAccounts } from "../../packages/sdk/instructions.ts";
import { APPROVED, CANDIDATE } from "./manifest.mjs";
import { canonicalPool, observe, WSOL } from "../live/pumpswap.mjs";
import { helius, requireCluster, sourceReader } from "../live/runtime.mjs";

const n = x => BigInt(x.toString());
const status = x => ["WARMUP", "ACTIVE", "REDUCE_ONLY", "HALTED"][Number(x)] ?? "UNKNOWN";
async function main() {
  const devnet = helius("devnet");
  const mainnet = helius("mainnet");
  await Promise.all([requireCluster(devnet), requireCluster(mainnet)]);
  const mint = new PublicKey(CANDIDATE.mint);
  const market = PublicKey.findProgramAddressSync(
    [Buffer.from("market"), mint.toBuffer(), WSOL.toBuffer(), Buffer.from([1,0])], DARDO_PROGRAM_ID)[0];
  const { feed, book } = marketAccounts(market, "live");
  const { userMargin, position } = traderAccounts(market, new PublicKey(APPROVED.deployer), 0n);
  const coder = dardoInstructions(devnet).program.coder.accounts;
  const {context, value:[feedInfo, bookInfo, marginInfo, positionInfo, clock]} =
    await devnet.connection.getMultipleAccountsInfoAndContext([feed, book, userMargin, position, SYSVAR_CLOCK_PUBKEY], "confirmed");
  const decode = (name, info) => {
    if (!info?.owner.equals(DARDO_PROGRAM_ID)) throw new Error("Missing or invalid Dardo account");
    return coder.decode(name, info.data);
  };
  const f = decode("priceFeed", feedInfo);
  const b = decode("marketBook", bookInfo);
  const m = decode("userMargin", marginInfo);
  if (!clock || !f.market.equals(market) || f.history.length !== 64) throw new Error("Invalid feed or clock");
  const now = clock.data.readBigInt64LE(32);
  const len = Number(f.len), head = Number(f.head);
  if (!Number.isInteger(len) || len<0 || len>64 || !Number.isInteger(head) || head<0 || head>=64) throw new Error("Invalid ring");
  const entries = Array.from({length:len}, (_, i) => f.history[(head + 64 - len + i) % 64]);
  const history = entries.map((entry,i)=>({
    sequence:entry.sequence.toString(), timestamp:entry.timestamp.toString(),
    gapSeconds:i ? Number(n(entry.timestamp)-n(entries[i-1].timestamp)) : null
  }));
  const sourceAge = now-n(f.latest.timestamp), receivedAge = now-n(f.receivedAt);
  const coverage = entries.length ? Number(n(f.latest.timestamp)-n(entries[0].timestamp)) : 0;
  console.log(JSON.stringify({diagnostic:"oracle-ring",slot:context.slot,market:market.toBase58(),
    storedStatus:status(f.status), coherent:Number(f.coherent), sourceValid:Number(f.sourceValid),
    sequence:f.latest.sequence.toString(), sourceSlot:f.sourceSlot.toString(), sourceTimestamp:f.latest.timestamp.toString(),
    receivedAt:f.receivedAt.toString(), devnetClock:now.toString(),
    sourceAgeSeconds:Number(sourceAge), receivedAgeSeconds:Number(receivedAge),
    retainedSamples:len, retainedCoverageSeconds:coverage,
    depthLamports:f.depth.toString(), marketActive:b.active,
    freeLamports:m.free.toString(), lockedLamports:m.locked.toString(), reservedLamports:b.reserved.toString(),
    nonce:m.nextNonce.toString(), positionExists:!!positionInfo, history},null,2));
  const start = Date.now();
  try {
    const expected = canonicalPool(mint);
    const sample = await observe(sourceReader(mainnet.connection), expected, Number(n(f.sourceSlot)));
    const clockNow = await devnet.connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY,"confirmed");
    if (!clockNow) throw new Error("Missing Devnet clock");
    const devnetNow = clockNow.data.readBigInt64LE(32);
    console.log(JSON.stringify({diagnostic:"current-source",pool:expected.pool.toBase58(),
      sourceSlot:sample.sourceSlot.toString(),sourceTimestamp:sample.timestamp.toString(),
      devnetClock:devnetNow.toString(),sourceAgeSeconds:Number(devnetNow-sample.timestamp),
      depthLamports:sample.depth.toString(),readMilliseconds:Date.now()-start},null,2));
  } catch(error) {
    // Only fixed labels; never print transport errors that could expose RPC URLs.
    console.log(JSON.stringify({diagnostic:"current-source",status:"unavailable",
      readMilliseconds:Date.now()-start}));
  }
}
main().catch(()=>{console.error("Oracle read-only diagnosis stopped; check RPC or registered accounts.");process.exitCode=1;});
