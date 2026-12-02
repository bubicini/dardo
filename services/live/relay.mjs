import { AMM, canonicalPool, migrationTime, observe } from "./pumpswap.mjs";

export const asBig = number => BigInt(number.toString());

export async function discover(reader, base, signature) {
  const expected = canonicalPool(base);
  if (signature === undefined) {
    let before;
    for (let page = 0; page < 3; page++) {
      const history = await reader.signatures(expected.pool, { limit: 32, before });
      if (history.length === 0) break;
      const last = history.at(-1).signature;
      if (last === before) break;
      if (history.length < 32) { signature = last; break; }
      before = last;
    }
  }
  if (typeof signature !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature)) {
    throw new Error("Supply the confirmed Pump migrate signature if bounded discovery cannot find it");
  }
  const createdAt = migrationTime(await reader.transaction(signature), expected);
  const sample = await observe(reader, expected);
  if (sample.timestamp < createdAt) throw new Error("Pool snapshot predates migration");
  return { expected, createdAt, sample };
}

export function nextObservation(feed, sample, now, createdAt, pool) {
  const last = asBig(feed.latest.timestamp);
  if (sample.timestamp < createdAt || sample.timestamp > now || now - sample.timestamp > 15n
      || sample.sourceSlot <= asBig(feed.sourceSlot) || (last > 0n && sample.timestamp - last < 5n)) return null;
  const prior = BigInt("0x" + feed.latest.markLo.toString(16))
    | (BigInt("0x" + feed.latest.markHi.toString(16)) << 64n);
  const change = prior > sample.mark ? prior - sample.mark : sample.mark - prior;
  const bps = prior === 0n ? 0n : (change * 10_000n + prior - 1n) / prior;
  return { pool, sourceProgram: AMM, network: "mainnet", version: 1,
    sourceSlot: sample.sourceSlot, timestamp: sample.timestamp, sequence: asBig(feed.latest.sequence) + 1n,
    mark: sample.mark, depth: sample.depth, volatilityBps: Number(bps > 65535n ? 65535n : bps), sourceValid: true };
}

export async function relayStep({ reader, expected, readFeed, readClock, createdAt, publish }) {
  const feed = await readFeed();
  const sample = await observe(reader, expected, Number(asBig(feed.sourceSlot)));
  const payload = nextObservation(feed, sample, await readClock(), createdAt, expected.pool);
  if (!payload) return false;
  await publish(payload);
  return true;
}
