import { AMM, canonicalPool, migrationTime, observe } from "./pumpswap.mjs";

export const asBig = number => BigInt(number.toString());

export async function discover(reader, base, signature, { standardOnly = false, baseProgram } = {}) {
  const expected = canonicalPool(base, baseProgram);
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
  const sample = await observe(reader, expected, undefined, { standardOnly });
  if (sample.timestamp < createdAt) throw new Error("Pool snapshot predates migration");
  return { expected, createdAt, sample };
}

// Poll more often than the minimum *source timestamp* interval. A five-second
// wall-clock poll can observe a four-second chain timestamp delta, skip it,
// then miss the ten-second upper bound. Never change source timestamps.
export const RELAY_POLL_MS = 2000;

export function observationReason(feed, sample, now, createdAt) {
  const last = asBig(feed.latest.timestamp);
  if (sample.timestamp < createdAt) return "before-migration";
  if (sample.timestamp > now) return "source-ahead-of-devnet";
  if (now - sample.timestamp > 15n) return "source-stale";
  if (sample.sourceSlot <= asBig(feed.sourceSlot)) return "source-slot-not-advanced";
  if (last > 0n && sample.timestamp - last < 5n) return "minimum-cadence";
  return "publish";
}

export function nextObservation(feed, sample, now, createdAt, pool) {
  if (observationReason(feed, sample, now, createdAt) !== "publish") return null;
  const prior = BigInt("0x" + feed.latest.markLo.toString(16))
    | (BigInt("0x" + feed.latest.markHi.toString(16)) << 64n);
  const change = prior > sample.mark ? prior - sample.mark : sample.mark - prior;
  const bps = prior === 0n ? 0n : (change * 10_000n + prior - 1n) / prior;
  return { pool, sourceProgram: AMM, network: "mainnet", version: 1,
    sourceSlot: sample.sourceSlot, timestamp: sample.timestamp, sequence: asBig(feed.latest.sequence) + 1n,
    mark: sample.mark, depth: sample.depth, volatilityBps: Number(bps > 65535n ? 65535n : bps), sourceValid: true };
}

export async function relayStep({ reader, expected, readFeed, readClock, createdAt, publish, standardOnly = false,
  report = () => {}, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  let feed = await readFeed();
  const sample = await observe(reader, expected, Number(asBig(feed.sourceSlot)), { standardOnly });
  let now = await readClock();
  let last = asBig(feed.latest.timestamp);
  let clockWaits = 0;
  // Keep the exact confirmed Mainnet sample if it is otherwise eligible but
  // one or two seconds ahead of Devnet. Resampling Mainnet on each retry can
  // chase a clock that remains one second ahead indefinitely. Never rewrite
  // the source timestamp; bound waiting, and re-read confirmed feed and clock
  // before publishing a retained sample.
  if (sample.timestamp > now && sample.timestamp - now <= 2n
      && sample.timestamp >= createdAt && sample.sourceSlot > asBig(feed.sourceSlot)
      && (last === 0n || sample.timestamp - last >= 5n)) {
    while (sample.timestamp > now && clockWaits < 4) {
      await sleep(500);
      clockWaits++;
      now = await readClock();
    }
    feed = await readFeed();
    now = await readClock();
    last = asBig(feed.latest.timestamp);
  }
  const reason = observationReason(feed, sample, now, createdAt);
  report({ reason, sourceSlot: sample.sourceSlot.toString(), sourceTimestamp: sample.timestamp.toString(),
    sourceAgeSeconds: Number(now - sample.timestamp), gapSeconds: last > 0n ? Number(sample.timestamp - last) : null,
    clockWaits });
  const payload = nextObservation(feed, sample, now, createdAt, expected.pool);
  if (!payload) return false;
  await publish(payload);
  return true;
}
