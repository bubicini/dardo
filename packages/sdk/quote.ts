const BPS = 10_000n;
export const U64_MAX = (1n << 64n) - 1n;
export const PRICE_MAX = 100_000_000_000_000_000_000_000n;
export const MAX_QUOTE_SEQUENCE_ADVANCE = 3n;

export function quoteSequenceAllowed(signed: bigint, current: bigint) {
  return signed >= 0n && current <= U64_MAX && current >= signed && current - signed <= MAX_QUOTE_SEQUENCE_ADVANCE;
}

const MAX_NOTIONAL = 1_000_000_000_000_000n;

export type Side = "long" | "short";
export interface Terms {
  cap: bigint;
  openBps: bigint;
  closeBps: bigint;
  koBps: bigint;
  rewardCap: bigint;
}
export interface QuoteInput {
  margin: bigint;
  leverage: bigint;
  entry: bigint;
  mark: bigint;
  side: Side;
  permissionless: boolean;
  terms: Terms;
  // Only cap=0 positions may use an absolute immutable reserve.
  profitReserve?: bigint;
}

function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

function ceilDiv(a: bigint, b: bigint): bigint {
  return a / b + (a % b === 0n ? 0n : 1n);
}

export function quote(input: QuoteInput) {
  const { margin, leverage, entry, mark, side, permissionless, terms } = input;
  const { cap, openBps, closeBps, koBps, rewardCap } = terms;
  if (margin < 10_000n || margin > U64_MAX || leverage < 1n || leverage > 100n ||
      cap < 0n || cap > 4n || entry < 1n || entry > PRICE_MAX ||
      openBps < 0n || openBps > BPS || closeBps < 0n ||
      closeBps > BPS || koBps < 1n || koBps >= BPS || rewardCap < 0n ||
      rewardCap > U64_MAX || (side !== "long" && side !== "short")) {
    throw new Error("InvalidInput");
  }
  const notional = margin * leverage;
  if (notional > U64_MAX) throw new Error("Overflow");
  if (notional > MAX_NOTIONAL) throw new Error("InvalidInput");
  const reserve = cap === 0n ? input.profitReserve : margin * cap;
  if (typeof reserve !== "bigint" || reserve <= 0n ||
      (cap !== 0n && input.profitReserve !== undefined && input.profitReserve !== reserve) ||
      (cap === 0n && side === "short" && reserve > notional)) throw new Error("InvalidInput");
  if (margin + reserve > U64_MAX) throw new Error("Overflow");
  const openFee = ceilDiv(notional * openBps, BPS);
  const quotedCloseFee = ceilDiv(notional * closeBps, BPS);
  const koBudget = margin * koBps / BPS;
  if (quotedCloseFee >= koBudget) throw new Error("UnviablePosition");

  if (mark < 1n || mark > PRICE_MAX) throw new Error("InvalidInput");

  const delta = (mark - entry) * (side === "long" ? 1n : -1n);
  const pnl = delta < 0n
    ? -min(ceilDiv(notional * -delta, entry), margin)
    : min(notional * delta / entry, reserve);
  const gross = margin + pnl;
  const closeFee = min(gross, quotedCloseFee);
  const loss = pnl < 0n ? -pnl : 0n;
  const reason = loss + closeFee >= koBudget ? "KO" : pnl === reserve ? "CAP" : "VOLUNTARY";
  const remainder = gross - closeFee;
  const reward = permissionless && reason === "KO" ? min(remainder / 10n, rewardCap) : 0n;
  return { notional, reserve, openFee, pnl, gross, closeFee, reward, payout: remainder - reward, reason };
}
