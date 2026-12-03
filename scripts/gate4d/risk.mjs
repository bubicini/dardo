import { quote } from "../../packages/sdk/quote.ts";

export const SOL = 1_000_000_000n;
export const BPS = 10_000n;
export const TIERS = [
  { leverage: 25n, depth: 250n * SOL, age: 86_400, volatility: 150n, utilization: 5_000n },
  { leverage: 50n, depth: 1_000n * SOL, age: 604_800, volatility: 75n, utilization: 5_500n },
  { leverage: 100n, depth: 5_000n * SOL, age: 2_592_000, volatility: 25n, utilization: 6_000n },
];
export const minimum = (a, b) => a < b ? a : b;
const max = (a, b) => a > b ? a : b;
export const ceilDiv = (n, d) => (n + d - 1n) / d;

export function deviation(a, b) {
  return ceilDiv((a > b ? a - b : b - a) * BPS, b);
}
export const disagreement = (a, b) => deviation(max(a, b), minimum(a, b));

export function integerSqrt(n) {
  if (n < 0n) throw new Error("negative-square-root");
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    const next = (x + n / x) >> 1n;
    if (next >= x) return x;
    x = next;
  }
}

export function constantProductDepth(quoteReserve) {
  if (quoteReserve <= 0n) throw new Error("nonpositive-reserve");
  const square = quoteReserve * quoteReserve;
  const up = integerSqrt(square * 101n / 100n) - quoteReserve;
  const downRoot = integerSqrt(square * 99n / 100n);
  const down = quoteReserve - downRoot - BigInt(downRoot * downRoot * 100n !== square * 99n);
  return { up, down };
}

export function reportWindow(rows, sources) {
  const history = [];
  let latest;
  let longest = 0;
  let n = 0;
  for (const row of rows) {
    if (!sources.every(source => row[source]?.mark)) {
      history.length = 0;
      continue;
    }
    if (history.length) {
      const last = history.at(-1);
      if (row.slot <= last.slot || row.timestamp - last.timestamp < 5) continue;
      if (row.timestamp - last.timestamp > 10) history.length = 0;
    }
    history.push(row);
    n++;
    longest = Math.max(longest, row.timestamp - history[0].timestamp);
    while (history.length > 1 && history[1].timestamp <= row.timestamp - 300) history.shift();
    if (row.timestamp - history[0].timestamp >= 300) latest = [...history];
  }
  if (!latest) return { observations: n, longest, complete: false };
  const end = latest.at(-1).timestamp;
  const metrics = {};
  for (const source of sources) {
    const price = row => BigInt(row[source].mark);
    const twap = window => latest.slice(0, -1).reduce((sum, row, index) =>
      sum + price(row) * BigInt(Math.max(0, latest[index + 1].timestamp - Math.max(row.timestamp, end - window))), 0n) / BigInt(window);
    const marks = latest.map(price);
    metrics[source] = {
      minDepth: latest.map(row => BigInt(row[source].depth)).reduce(minimum),
      ...(latest.every(row => row[source].up !== undefined && row[source].down !== undefined) && {
        minUp: latest.map(row => BigInt(row[source].up)).reduce(minimum),
        minDown: latest.map(row => BigInt(row[source].down)).reduce(minimum),
      }),
      volatility: marks.slice(1).reduce((peak, mark, index) => max(peak, deviation(mark, marks[index])), 0n),
      range: disagreement(marks.reduce(max), marks.reduce(minimum)),
      spotFast: deviation(marks.at(-1), twap(30)),
      fastSlow: deviation(twap(30), twap(300)),
    };
  }
  const agreement = sources.length === 2 ? latest.reduce((peak, row) =>
    max(peak, disagreement(BigInt(row[sources[0]].mark), BigInt(row[sources[1]].mark))), 0n) : undefined;
  return { observations: n, longest, complete: true, samples: latest.length, from: latest[0].slot,
    to: latest.at(-1).slot, timestamp: end, agreement, metrics };
}

export function exposure({ depth, capital, tier, liabilityBudget, sideOnly = false }) {
  const reserve = minimum(capital * tier.utilization / BPS, liabilityBudget ?? capital);
  const oi = minimum(minimum(depth, 2n * capital), reserve * tier.leverage / 4n);
  const oneSided = minimum(oi, depth / 2n);
  const favorableWithOffsets = (oi + oneSided) / 2n;
  return { reserve, oi, oneSided, favorableWithOffsets, notionalPerTrade: depth / 4n,
    fundedMargin: (sideOnly ? oneSided : favorableWithOffsets) / tier.leverage };
}

export function payoff({ margin, leverage, moveBps, side = "long" }) {
  if (margin < 10_000n) return { net: 0n, pnl: 0n, reserve: 0n };
  const entry = 10n ** 18n;
  const mark = entry * (BPS + moveBps) / BPS;
  const terms = { cap: 4n, openBps: 6n, closeBps: 6n, koBps: 8500n, rewardCap: 10_000_000n };
  const q = quote({ margin, leverage, entry, mark, side, terms, permissionless: false });
  return { net: q.pnl - q.openFee - q.closeFee, pnl: q.pnl, reserve: q.reserve, reason: q.reason };
}

// Conditional fee drag under chosen economics, never an empirical minimum.
// Depth is a fee-free turnover proxy; recovery assumes unconstrained unwind.
export function feeDrag(venues) {
  return venues.reduce((sum, venue) => {
    const { turnover, feeBps, recapturedBps, replenishments = 1n } = venue;
    if (turnover < 0n || feeBps < 0n || recapturedBps < 0n || recapturedBps > BPS || replenishments < 1n) {
      throw new Error("invalid-fee-scenario");
    }
    return sum + 2n * turnover * feeBps * (BPS - recapturedBps) * replenishments / (BPS * BPS);
  }, 0n);
}

export function policyGate({ ready, distinct, fresh, overlap, age, depth, volatility, agreement,
  agreementLimit, tier, extraction, certifiedCost, factor }) {
  if (!ready || !distinct || !fresh || overlap) return "SOURCE";
  if (age < tier.age || depth < tier.depth || volatility > tier.volatility || agreement > agreementLimit) return "SCREEN";
  if (certifiedCost <= 0n || extraction * factor > certifiedCost) return "ECONOMICS";
  return "ELIGIBLE_RESEARCH_ONLY";
}
