import { createHash } from "node:crypto";
import { Connection, PublicKey } from "@solana/web3.js";
import { AMM, PUMP, TOKEN, canonicalPool, decodeSnapshot, migrationTime, WSOL } from "../../services/live/pumpswap.mjs";
import { sourceReader, helius, requireCluster, pause } from "../../services/live/runtime.mjs";
import { DLMM, decodeDlmm, pairHeader } from "./dlmm.mjs";
import { constantProductDepth, minimum } from "./risk.mjs";

const markets = [
  ["TROLL", "5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2", "Cgnuirsk5dQ9Ka1Grnru7J8YW1sYncYUjiXvYxT7G4iZ",
    "3LcJn6WuBNwYHyjx6AzntY15q4gKd6ou8qdVRJGLRAhbr4Lrm8AkGJUKiB2hPXUwDNa7EcRuLQJLzn4izxy6H2kJ", "3bwR8SwCKGsZkX1xjn8qsMn2J6DDzpwmshEBJ5najxhgFe3mehYSCcy5oTJecYhnC9Ny9nvJJxg4XyRpq3TrXJKE"],
  ["NEET", "Ce2gx9KGXJ6C9Mp5b5x1sn9Mg87JwEbrQby4Zqo3pump", "BkocTzcvrhjwy38EYVyvhhVydeyqedasLVCJ8Z2HFyCN",
    "3fH4mMhgC98FfQeDDthHTxHRt12U9NUHHyUcVzTbFhjsWANVd6bhjJRBvo93c49tXKTQKuCWgoFBRCnun1KPciS4", "2Qvy42HM2fY5CTVwiwgGX9rBfzcMupZgmvkRY63pp527VoveTcdTKiTibYjPyzXkHr2gf6LeShKRmFB5xszSNZTj"],
  ["CATE", "Ai66LHZG9MCzg1WKdawwqduVAXpNDUuV8M3uyq5ppump", "qhJ7kLjrE68sbDF11CpwMt3P9rqiwZtretM5ZzeAX6o",
    "3UkAX1Sn9HAAwHynvUnx1PQdrxjSxifGe2YY3qBXEQd8FSaHAN8TyhSjhrugwmoryZK6imQn6PA39gLPLxH4NrG3"],
  ["ANSEM", "9cRCn9rGT8V2imeM2BaKs13yhMEais3ruM3rPvTGpump", "6e7V9eegCHw997T72MxgwwJipZ6GJyZF8NvjkzT1rvpN",
    "Q8uA1zn27PzG7zhe53VPm5qkE7duD4MLdPpj5s8Ugf8FMNksqUDN5aAPTuZSV6MRmC4C57UxypxF6zaHzt1QT8K"],
].map(([name, mint, secondary, proof, secondaryProof]) => ({ name, expected: canonicalPool(new PublicKey(mint)),
  secondary: new PublicKey(secondary), proof, secondaryProof }));
const otherPools = {
  DAMM: new PublicKey("BBG5UKhhmMe3P7uvrouM5i13Mh4coRS6D9K11Csrtvpn"),
  CLMM: new PublicKey("DeNFmyYsMPyAcZx4NChYaU68zcqBQZuntQHwEyBrFE7f"),
  FARTCOIN: canonicalPool(new PublicKey("9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump")).pool,
  USELESS: canonicalPool(new PublicKey("Dz9mQ9NzkBcCsuGPFJ3r1bS4wgqKMHBPiVuniW8Mbonk")).pool,
};
const CLMM_PROGRAM = new PublicKey("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");
const maxSkew = 15;

function migrationV2(tx, expected) {
  if (!tx?.meta || tx.meta.err || !Number.isSafeInteger(tx.blockTime) || tx.blockTime <= 0) throw new Error("invalid-migration");
  const msg = tx.transaction.message;
  const keys = msg.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses });
  const match = msg.compiledInstructions.some(ix => {
    const at = i => keys.get(ix.accountKeyIndexes[i]);
    const index = ix.accountKeyIndexes[10];
    return keys.get(ix.programIdIndex)?.equals(PUMP)
      && Buffer.from(ix.data).subarray(0, 8).equals(Buffer.from([187, 203, 18, 31, 206, 237, 254, 41]))
      && at(2)?.equals(expected.base) && at(3)?.equals(WSOL) && at(9)?.equals(AMM)
      && at(10)?.equals(expected.pool) && at(11)?.equals(expected.creator)
      && tx.meta.preBalances[index] === 0 && tx.meta.postBalances[index] > 0;
  });
  if (!match) throw new Error("migration-v2-proof-mismatch");
  return tx.blockTime;
}

function clmmQuoteKey(info, pool, base) {
  // Raydium PoolState packed layout at 6d7a0f82d2f293c553c69aaf943377367c6c4cc6.
  if (!info?.owner.equals(CLMM_PROGRAM) || info.executable || info.data.length !== 1544
      || !info.data.subarray(0, 8).equals(Buffer.from([247, 237, 227, 245, 215, 195, 222, 70]))) {
    throw new Error("unsupported-clmm-header");
  }
  const [config, mint0, mint1, vault0, vault1] = [9, 73, 105, 137, 169].map(offset =>
    new PublicKey(info.data.subarray(offset, offset + 32)));
  const native0 = mint0.equals(WSOL);
  const [derived, bump] = PublicKey.findProgramAddressSync([Buffer.from("pool"),
    config.toBuffer(), mint0.toBuffer(), mint1.toBuffer()], CLMM_PROGRAM);
  if (!derived.equals(pool) || bump !== info.data[8] || !(native0 ? mint1.equals(base) : mint0.equals(base) && mint1.equals(WSOL))) {
    throw new Error("clmm-identity-mismatch");
  }
  return native0 ? vault0 : vault1;
}
const asJSON = data => console.log(JSON.stringify(data, (_, value) => typeof value === "bigint" ? value.toString() : value));
const failure = error => /^[a-z-]+$/.test(error.message) ? error.message : "rpc-or-data-error";
const addresses = expected => [expected.pool, expected.base, WSOL, expected.baseVault, expected.quoteVault, expected.global];

async function run() {
  const args = process.argv.slice(2);
  if (args.some(arg => !["--window", "--helius", "--full"].includes(arg))) throw new Error("unsupported-option");
  const rpc = args.includes("--helius") ? helius("mainnet") : {
    genesis: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
    connection: new Connection("https://api.mainnet-beta.solana.com", {
      commitment: "confirmed", disableRetryOnRateLimit: true,
      fetch: (url, options) => fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(6500) }),
    }),
  };
  await requireCluster(rpc);
  const read = sourceReader(rpc.connection);
  let minSlot;
  let heads = new Map();
  const snapshot = async keys => {
    const unique = [...new Map(keys.map(k => [k.toBase58(), k])).values()];
    const { context, value } = await read.snapshot(unique, minSlot);
    minSlot = context.slot;
    return { slot: context.slot, get: key => value[unique.findIndex(k => k.equals(key))] };
  };
  const refresh = async () => {
    const initial = await snapshot([...markets.map(m => m.secondary), ...Object.values(otherPools)]);
    heads = new Map(markets.map(m => {
      try { return [m.name, pairHeader(initial.get(m.secondary), m.secondary, m.expected.base)]; }
      catch (error) { return [m.name, { error: failure(error) }]; }
    }));
    return Object.fromEntries(Object.entries(otherPools).map(([name, pool]) =>
      [name, { pool, owner: initial.get(pool)?.owner ?? null }]));
  };
  const alternatives = await refresh();
  const stop = Date.now() + (args.includes("--window") ? 338_000 : 0);
  let previous = 0;
  do {
    const start = Date.now();
    try {
      const keys = markets.flatMap(market => {
        const head = heads.get(market.name);
        return [...addresses(market.expected), market.secondary, ...(head.error ? [] :
          [head.reserveX, head.reserveY, ...head.arrays.map(a => a.address)])];
      });
      const { slot, get } = await snapshot(keys);
      const timestamp = await read.blockTime(slot);
      if (!Number.isSafeInteger(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > maxSkew) throw new Error("stale-slot-time");
      if (timestamp > previous) {
        previous = timestamp;
        for (const m of markets) {
          const head = heads.get(m.name);
          let pump, dlmm;
          try {
            pump = decodeSnapshot(m.expected, addresses(m.expected).map(get));
            const padded = Buffer.alloc(287);
            get(m.expected.pool).data.copy(padded, 0, 0, padded.length);
            const virtual = (padded.readBigInt64LE(253) << 64n) | padded.readBigUInt64LE(245);
            const accrued = padded.readBigUInt64LE(271) + padded.readBigUInt64LE(279);
            pump.directional = constantProductDepth(minimum(pump.sol + virtual, pump.sol - accrued));
          }
          catch (error) { pump = { error: failure(error), mintOwner: get(m.expected.base)?.owner ?? null }; }
          try {
            if (head.error) throw new Error(head.error);
            const current = pairHeader(get(m.secondary), m.secondary, m.expected.base);
            if (current.arrays.some(a => !head.arrays.some(old => old.address.equals(a.address)))) {
              throw new Error("bin-range-changed-replan");
            }
            dlmm = decodeDlmm(m.secondary, m.expected.base, get);
            if (args.includes("--full")) dlmm.binHashes = Object.fromEntries(dlmm.arrays.map(a => {
              const raw = get(new PublicKey(a));
              return [a, raw ? createHash("sha256").update(raw.data).digest("hex") : null];
            }));
            else delete dlmm.bins;
          } catch (error) {
            dlmm = { error: failure(error) };
            if (dlmm.error === "bin-range-changed-replan") await refresh();
          }
          asJSON({ type: "snapshot", genesis: rpc.genesis, market: m.name, mint: m.expected.base, slot, timestamp,
            pumpPool: m.expected.pool, secondary: m.secondary, pump, dlmm });
        }
      }
    } catch (error) { asJSON({ type: "gap", at: new Date().toISOString(), error: failure(error) }); }
    if (!args.includes("--window")) break;
    await pause(Math.max(100, 5100 - (Date.now() - start)));
  } while (Date.now() < stop);
  for (const m of markets) {
    const proof = m.proof;
    try {
      const tx = proof ? await read.transaction(proof) : null;
      let time, instruction;
      try { time = migrationTime(tx, m.expected); instruction = "migrate"; }
      catch { time = migrationV2(tx, m.expected); instruction = "migrate_v2"; }
      asJSON({ type: "migration", market: m.name, signature: proof, slot: tx.slot, timestamp: time, instruction });
    } catch { asJSON({ type: "migration", market: m.name, error: "migration-proof-unverified" }); }
    await pause(350);
    const secondaryProof = m.secondaryProof;
    if (secondaryProof) {
      try {
        const tx = await read.transaction(secondaryProof);
        const msg = tx.transaction.message;
        const keys = msg.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses });
        const index = Array.from({ length: keys.length }, (_, i) => i).find(i => keys.get(i).equals(m.secondary));
        if (tx.meta.err || !tx.blockTime || index === undefined || !tx.meta.postBalances[index]
          || ![...msg.compiledInstructions, ...(tx.meta.innerInstructions ?? []).flatMap(item =>
            item.instructions.map(ix => ({ programIdIndex: ix.programIdIndex, accountKeyIndexes: ix.accounts })))]
            .some(ix => keys.get(ix.programIdIndex)?.equals(DLMM) && ix.accountKeyIndexes.includes(index))) throw new Error("wrong-dlmm-history");
        asJSON({ type: "secondary-age-lower-bound", market: m.name, signature: secondaryProof,
          slot: tx.slot, timestamp: tx.blockTime });
      } catch { asJSON({ type: "secondary-age-lower-bound", market: m.name, error: "history-unverified" }); }
    }
  }
  asJSON({ type: "alternate-owner-screen", ...alternatives });
  try {
    const pool = otherPools.CLMM;
    const base = markets[0].expected.base;
    const first = await snapshot([pool]);
    const vault = clmmQuoteKey(first.get(pool), pool, base);
    const second = await snapshot([pool, vault]);
    const info = second.get(vault);
    if (!clmmQuoteKey(second.get(pool), pool, base).equals(vault) || !info?.owner.equals(TOKEN) || info.executable
      || info.data.length !== 165 || !new PublicKey(info.data.subarray(0, 32)).equals(WSOL)
      || !new PublicKey(info.data.subarray(32, 64)).equals(pool) || info.data[108] !== 1
      || info.data.readUInt32LE(109) !== 1) throw new Error("invalid-clmm-vault");
    const amount = info.data.readBigUInt64LE(64);
    if (!Number.isSafeInteger(info.lamports) || BigInt(info.lamports) < amount + info.data.readBigUInt64LE(113)) {
      throw new Error("unbacked-clmm-vault");
    }
    asJSON({ type: "clmm-rejection-upper-bound", market: "TROLL", pool, vault, slot: second.slot, quoteVaultLamports: amount });
  } catch (error) { asJSON({ type: "clmm-rejection-upper-bound", market: "TROLL", error: failure(error) }); }
}

run().catch(error => { console.error(failure(error)); process.exitCode = 1; });
