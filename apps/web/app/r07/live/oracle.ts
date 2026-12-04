import type { DardoAccounts } from "@adaptive-perps/sdk/instructions";
import { PRICE_MAX } from "@adaptive-perps/sdk/quote";

export const integer = (value: { toString(): string }) => BigInt(value.toString());
const max = (a: bigint, b: bigint) => a > b ? a : b;

export function observationPrice(sample: DardoAccounts["priceFeed"]["latest"]) {
  return (integer(sample.markHi) << 64n) | integer(sample.markLo);
}

function deviation(mark: bigint, reference: bigint) {
  if (!reference) return 65535n;
  const difference = mark >= reference ? mark - reference : reference - mark;
  return (difference * 10000n + reference - 1n) / reference;
}

// Keep the window weighting and effective-state precedence aligned with PriceFeed::evaluate/effective.
export function assessOracle(feed: DardoAccounts["priceFeed"], now: bigint) {
  const sequence = integer(feed.latest.sequence);
  const mark = observationPrice(feed.latest);
  const age = now - integer(feed.sourceCreatedAt);
  const observed = integer(feed.latest.timestamp);
  const result = { mark, sequence, depth: integer(feed.depth), age, observed, volatility: 0n, spotFast: 65535n, fastSlow: 65535n };
  if (!sequence) return { ...result, status: "Warmup" as const };
  if ([observed, integer(feed.receivedAt)].some(time => time > now || now - time > 15n)) {
    return { ...result, status: "Stale" as const };
  }
  if (feed.sourceValid !== 1 || feed.status > 2 || age < 0n || !result.depth ||
      mark < 1n || mark > PRICE_MAX || !integer(feed.sourceSlot) ||
      feed.len < 1 || feed.len > 64 || feed.head >= 64) {
    return { ...result, status: "Halted" as const };
  }
  const samples = Array.from({ length: feed.len }, (_, index) =>
    feed.history[(feed.head + 64 - feed.len + index) % 64]);
  const slowStart = now - 300n;
  const fastStart = now - 30n;
  if (feed.status === 0 || integer(samples[0].timestamp) > slowStart) {
    return { ...result, status: "Warmup" as const };
  }

  let fast = 0n;
  let slow = 0n;
  let volatility = BigInt(feed.reportedVolatilityBps);
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    const next = samples[i + 1];
    const start = integer(sample.timestamp);
    const end = next ? integer(next.timestamp) : now;
    const price = observationPrice(sample);
    if (next && end >= slowStart) volatility = max(volatility, deviation(observationPrice(next), price));
    slow += price * max(0n, end - max(start, slowStart));
    fast += price * max(0n, end - max(start, fastStart));
  }
  const spotFast = deviation(mark, fast / 30n);
  const fastSlow = deviation(fast / 30n, slow / 300n);
  const status = spotFast > 300n || fastSlow > 400n ? "Halted" :
    spotFast > 100n || fastSlow > 200n || feed.status === 2 ? "Reduce only" : "Active";
  return { ...result, volatility, status, spotFast, fastSlow };
}
